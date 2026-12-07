import { createRequire } from "node:module";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { arch, homedir, platform, release, tmpdir, userInfo } from "node:os";
import { basename, dirname, join } from "node:path";
import z from "@deepseek-ai/schemastery";
import { chmod, copyFile, mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { connect, createServer } from "node:net";
import { Worker } from "node:worker_threads";
import * as zlib from "node:zlib";
import { Context, Service } from "@deepseek-ai/cordis";
//#region lib/types/access.js
/**
* Per-session application grants, modelled on Claude's computer use: the
* model asks for named apps with request_access, the user approves through
* DSH's own approval prompt, and input is only delivered to granted apps.
* The DSH window itself and configured blocked apps are never controllable.
*/
/** The DSH desktop host: the agent must never type into its own chat. */
const HOST_EXES = ["deepseek harness.exe"];
/** Common Chinese / product names → executable base names. */
const ALIASES = {
	"记事本": ["notepad"],
	"notepad": ["notepad"],
	"计算器": [
		"calculatorapp",
		"calc",
		"applicationframehost"
	],
	"calculator": [
		"calculatorapp",
		"calc",
		"applicationframehost"
	],
	"画图": ["mspaint"],
	"paint": ["mspaint"],
	"文件资源管理器": ["explorer"],
	"资源管理器": ["explorer"],
	"文件管理器": ["explorer"],
	"file explorer": ["explorer"],
	"finder": ["explorer"],
	"任务栏": ["explorer"],
	"桌面": ["explorer"],
	"desktop": ["explorer"],
	"taskbar": ["explorer"],
	"开始菜单": ["startmenuexperiencehost", "searchhost"],
	"start menu": ["startmenuexperiencehost", "searchhost"],
	"设置": ["systemsettings", "applicationframehost"],
	"settings": ["systemsettings", "applicationframehost"],
	"谷歌浏览器": ["chrome"],
	"google chrome": ["chrome"],
	"chrome": ["chrome"],
	"edge": ["msedge"],
	"microsoft edge": ["msedge"],
	"浏览器": [
		"chrome",
		"msedge",
		"firefox"
	],
	"firefox": ["firefox"],
	"火狐": ["firefox"],
	"微信": ["weixin", "wechat"],
	"wechat": ["weixin", "wechat"],
	"qq": ["qq"],
	"钉钉": ["dingtalk"],
	"飞书": ["feishu", "lark"],
	"vs code": ["code"],
	"vscode": ["code"],
	"visual studio code": ["code"],
	"终端": ["windowsterminal", "wt"],
	"terminal": ["windowsterminal", "wt"],
	"windows terminal": ["windowsterminal"],
	"powershell": ["powershell", "pwsh"],
	"命令提示符": ["cmd"],
	"cmd": ["cmd"],
	"word": ["winword"],
	"excel": ["excel"],
	"powerpoint": ["powerpnt"],
	"ppt": ["powerpnt"],
	"outlook": ["outlook", "olk"],
	"wps": [
		"wps",
		"et",
		"wpp"
	],
	"任务管理器": ["taskmgr"],
	"task manager": ["taskmgr"],
	"截图工具": ["snippingtool"],
	"snipping tool": ["snippingtool"],
	"照片": ["photos", "applicationframehost"],
	"photos": ["photos"]
};
const DEFAULT_BLOCKED = [
	"1password",
	"bitwarden",
	"keepass",
	"keepassxc",
	"lastpass",
	"dashlane",
	"enpass",
	"nordpass",
	"proton pass"
];
/** Command interpreters and script hosts refused by open_application so it never acts as a hidden shell. */
const COMMAND_INTERPRETERS = /* @__PURE__ */ new Set([
	"cmd",
	"powershell",
	"pwsh",
	"wscript",
	"cscript",
	"mshta",
	"rundll32",
	"regsvr32",
	"msiexec",
	"conhost",
	"schtasks",
	"forfiles",
	"wsl",
	"bash",
	"sh",
	"命令提示符"
]);
/**
* True when an open_application target refers to a command interpreter or
* script host (with or without path/extension/arguments).
*/
function isCommandInterpreter(target) {
	const trimmed = target.trim();
	if (trimmed === "" || /^https?:\/\//i.test(trimmed)) return false;
	const first = trimmed.startsWith("\"") ? trimmed.slice(1).split("\"")[0] ?? "" : trimmed.split(/\s+/)[0] ?? "";
	const base = normalizeApp((first.split(/[\\/]/).pop() ?? first).replace(/\.(exe|com|bat|cmd)$/i, ""));
	if (COMMAND_INTERPRETERS.has(base)) return true;
	const whole = normalizeApp(trimmed.replace(/\.(exe|com|bat|cmd)$/i, ""));
	return COMMAND_INTERPRETERS.has(whole);
}
function normalizeApp(name) {
	return name.trim().toLowerCase().replace(/\.exe$/, "").replace(/\s+/g, " ");
}
function exeBase(win) {
	return normalizeApp(win.exe.split(/[\\/]/).pop() ?? "");
}
/** Executable names an app name stands for (UWP's shared frame host excluded). */
function exeNames(name) {
	const n = normalizeApp(name);
	return new Set([n.replace(/\s/g, ""), ...ALIASES[n] ?? []].filter((exe) => exe !== "applicationframehost"));
}
/** Do two app names refer to the same program ("explorer" and "文件资源管理器")? */
function sameApp(a, b) {
	const x = exeNames(a);
	for (const exe of exeNames(b)) if (x.has(exe)) return true;
	return false;
}
/**
* Windows shell surfaces that grab the foreground without being a place to
* work: the touch-keyboard / IME host and Snap Assist.
*/
function isTransientShell(win) {
	const exe = win.exe.toLowerCase();
	if (exe === "textinputhost.exe" || exe === "cu-helper.exe") return true;
	return exe === "explorer.exe" && (win.className === "XamlExplorerHostIslandWindow" || /贴靠助手|snap assist/i.test(win.title));
}
function isHostWindow(win) {
	return HOST_EXES.includes(win.exe.toLowerCase());
}
/** Split a normalized name into word tokens on whitespace and common exe separators. */
function nameTokens(value) {
	return value.split(/[\s._-]+/).filter(Boolean);
}
/** Does a granted (or requested) app name refer to this window? */
function appMatches(name, win) {
	const g = normalizeApp(name);
	const exe = exeBase(win);
	if (g === "" || exe === "") return false;
	const compactG = g.replace(/[\s._-]+/g, "");
	const compactExe = exe.replace(/[\s._-]+/g, "");
	if (exe === g || compactExe === compactG) return true;
	const aliases = ALIASES[g];
	if (aliases?.includes(exe) && exe !== "applicationframehost") return true;
	const gWords = nameTokens(g);
	if (gWords.length > 1 && exe.length >= 4 && gWords.includes(exe)) return true;
	if (exe === "applicationframehost") {
		const title = win.title.toLowerCase();
		return title.includes(g) || (aliases?.some((alias) => title.includes(alias)) ?? false);
	}
	return false;
}
var AccessControl = class {
	grants = /* @__PURE__ */ new Map();
	grant(session, names) {
		let set = this.grants.get(session);
		if (!set) this.grants.set(session, set = /* @__PURE__ */ new Set());
		const added = [];
		for (const name of names) {
			const n = normalizeApp(name);
			if (n && !set.has(n)) {
				set.add(n);
				added.push(n);
			}
		}
		return added;
	}
	granted(session) {
		return [...this.grants.get(session) ?? []];
	}
	isGranted(session, win) {
		return this.granted(session).some((name) => appMatches(name, win));
	}
	/** Names from `names` the session has not been granted yet (aliases count). */
	missing(session, names) {
		const set = this.grants.get(session) ?? /* @__PURE__ */ new Set();
		return names.filter((name) => !set.has(normalizeApp(name)) && ![...set].some((granted) => sameApp(granted, name)));
	}
	/** Remove matching app grants (or all grants when `name` is "all" / "*"). Returns revoked entries. */
	revoke(session, name) {
		const set = this.grants.get(session);
		if (!set || set.size === 0) return [];
		const q = normalizeApp(name);
		if (q === "" || q === "all" || q === "*") {
			const all = [...set];
			this.grants.delete(session);
			return all;
		}
		const removed = [];
		for (const item of [...set]) if (item === q || sameApp(item, q)) {
			set.delete(item);
			removed.push(item);
		}
		if (set.size === 0) this.grants.delete(session);
		return removed;
	}
	forget(session) {
		this.grants.delete(session);
	}
	/**
	* Why reading/observing `win` is refused, or undefined when allowed.
	* Always blocks DeepSeek Harness and blocked apps (password managers, user-blocked apps).
	* When `requireGrant` is true (e.g. CDP DOM inspection or clipboard read), also enforces
	* per-app session grants.
	*/
	readDenial(session, win, mode, blocked, action, requireGrant = false) {
		if (!win || win.exe === "") return void 0;
		const label = `${win.exe}${win.title ? ` ("${win.title.slice(0, 60)}")` : ""}`;
		if (isHostWindow(win)) return `Refused to ${action} ${label}: that is the DeepSeek Harness window itself.`;
		if ([...DEFAULT_BLOCKED, ...blocked].some((name) => appMatches(name, win))) return `Refused to ${action} ${label}: this app is blocked for computer use in the plugin settings.`;
		if (!requireGrant || mode === "allow-all" || this.isGranted(session, win)) return void 0;
		return `Refused to ${action} ${label}: the app is not granted for this session. Call request_access with this app's name first (granted so far: ${this.granted(session).join(", ") || "none"}).`;
	}
	/**
	* Why input may not go to `win`, or undefined when it may. `action` is a
	* short verb for the message ("click", "type into").
	*/
	denial(session, win, mode, blocked, action) {
		if (!win || win.exe === "") return void 0;
		const label = `${win.exe}${win.title ? ` ("${win.title.slice(0, 60)}")` : ""}`;
		if (isHostWindow(win)) return `Refused to ${action} ${label}: that is the DeepSeek Harness window you are chatting through. Bring the target app to the front first (open_application or windows focus), or minimize DeepSeek Harness.`;
		if ([...DEFAULT_BLOCKED, ...blocked].some((name) => appMatches(name, win))) return `Refused to ${action} ${label}: this app is blocked for computer use in the plugin settings. Ask the user to do this step themselves.`;
		if (mode === "allow-all" || this.isGranted(session, win)) return void 0;
		return `Refused to ${action} ${label}: the app is not granted for this session. Call request_access with this app's name first (granted so far: ${this.granted(session).join(", ") || "none"}).`;
	}
};
//#endregion
//#region lib/types/atomic-file.js
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/**
* Write `file` through a temp file and a rename. On Windows the rename fails
* while another process (a second DSH, an antivirus scan) has the target open,
* so it is retried briefly; the temp file never outlives the call.
*/
async function writeFileAtomic(file, data) {
	const tmp = `${file}.${process.pid}.tmp`;
	await writeFile(tmp, data);
	try {
		for (let attempt = 0;; attempt++) try {
			await rename(tmp, file);
			return;
		} catch (error) {
			const code = error.code;
			if (attempt >= 5 || code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") throw error;
			await sleep(40 * (attempt + 1));
		}
	} finally {
		await rm(tmp, { force: true }).catch(() => {});
	}
}
/** Remove `<file>.<pid>.tmp` leftovers older than a minute (from writes that died midway). */
async function sweepTempFiles(file) {
	const dir = dirname(file), prefix = `${basename(file)}.`;
	const names = await readdir(dir).catch(() => []);
	const cutoff = Date.now() - 6e4;
	for (const name of names) {
		if (!name.startsWith(prefix) || !/^\d+\.tmp$/.test(name.slice(prefix.length))) continue;
		const path = join(dir, name);
		const info = await stat(path).catch(() => void 0);
		if (info && info.mtimeMs < cutoff) await rm(path, { force: true }).catch(() => {});
	}
}
//#endregion
//#region lib/types/backend-stats.js
/**
* Lightweight Adaptive Backend Selection telemetry.
*
* Automatically records per-app, control-type and action-type execution outcomes
* across backends (uia, post_click, message, wheel_message, scroll_pattern,
* physical, cdp): success rate, no-effect rate, latency and foreground flashes.
* Uses that history to skip unreliable/slow backends (e.g. UIA point-click on
* Qt/Electron controls that ignore InvokePattern) and surfaces per-app summaries
* in diagnostics.
*/
const MAX_BUCKETS = 256;
const MIN_SAMPLES = 3;
const SAVE_DEBOUNCE_MS = 2e3;
function normApp(app) {
	return app.trim().toLowerCase() || "unknown";
}
function normControl(controlType) {
	const clean = (controlType ?? "").trim();
	return clean ? clean.slice(0, 32) : "*";
}
function bucketKey(app, controlType, action, backend) {
	return `${app}|${controlType}|${action}|${backend}`;
}
/** Map helper background mechanism strings to a normalized ExecutionBackend. */
function mechanismToBackend(mechanism, fallback = "uia") {
	switch (mechanism) {
		case "post_click": return "post_click";
		case "message": return "message";
		case "wheel_message": return "wheel_message";
		case "scroll_pattern": return "scroll_pattern";
		case "invoke":
		case "toggle":
		case "select":
		case "expand":
		case "value":
		case "field":
		case "uia": return "uia";
		case "cdp": return "cdp";
		case "physical": return "physical";
		default: return fallback;
	}
}
var BackendStatsStore = class {
	filePath;
	buckets = /* @__PURE__ */ new Map();
	lastBucketKey;
	lastBucketAt = 0;
	saveTimer;
	constructor(filePath) {
		this.filePath = filePath;
		if (filePath) this.load();
	}
	load() {
		if (!this.filePath || !existsSync(this.filePath)) return;
		try {
			const raw = JSON.parse(readFileSync(this.filePath, "utf8"));
			if (!Array.isArray(raw?.buckets)) return;
			for (const b of raw.buckets.slice(0, MAX_BUCKETS)) {
				if (!b || typeof b.app !== "string" || typeof b.action !== "string" || typeof b.backend !== "string") continue;
				const app = normApp(b.app);
				const controlType = normControl(b.controlType);
				const key = bucketKey(app, controlType, b.action, b.backend);
				this.buckets.set(key, {
					app,
					controlType,
					action: b.action,
					backend: b.backend,
					attempts: Math.max(0, Number(b.attempts) || 0),
					successes: Math.max(0, Number(b.successes) || 0),
					noEffects: Math.max(0, Number(b.noEffects) || 0),
					fgFlashes: Math.max(0, Number(b.fgFlashes) || 0),
					totalLatencyMs: Math.max(0, Number(b.totalLatencyMs) || 0),
					totalFgAwayMs: Math.max(0, Number(b.totalFgAwayMs) || 0),
					lastAt: Number(b.lastAt) || 0
				});
			}
		} catch {}
	}
	scheduleSave() {
		if (!this.filePath) return;
		if (this.saveTimer) return;
		this.saveTimer = setTimeout(() => {
			this.saveTimer = void 0;
			this.flush();
		}, SAVE_DEBOUNCE_MS);
		this.saveTimer.unref();
	}
	async flush() {
		if (!this.filePath) return;
		try {
			mkdirSync(dirname(this.filePath), { recursive: true });
			const payload = JSON.stringify({
				version: 1,
				buckets: [...this.buckets.values()]
			}, null, 2);
			await writeFileAtomic(this.filePath, payload);
		} catch {}
	}
	dispose() {
		if (this.saveTimer) {
			clearTimeout(this.saveTimer);
			this.saveTimer = void 0;
		}
	}
	evictIfNeeded() {
		if (this.buckets.size <= MAX_BUCKETS) return;
		const sorted = [...this.buckets.entries()].sort((a, b) => a[1].lastAt - b[1].lastAt);
		while (this.buckets.size > MAX_BUCKETS && sorted.length > 0) {
			const oldest = sorted.shift();
			this.buckets.delete(oldest[0]);
		}
	}
	/** Record one backend execution attempt and return its bucket key for optional follow-up feedback. */
	record(input) {
		const app = normApp(input.app);
		const controlType = normControl(input.controlType);
		const key = bucketKey(app, controlType, input.action, input.backend);
		const now = Date.now();
		const bucket = this.buckets.get(key) ?? {
			app,
			controlType,
			action: input.action,
			backend: input.backend,
			attempts: 0,
			successes: 0,
			noEffects: 0,
			fgFlashes: 0,
			totalLatencyMs: 0,
			totalFgAwayMs: 0,
			lastAt: now
		};
		bucket.attempts += 1;
		if (input.ok) bucket.successes += 1;
		if (input.noEffect) bucket.noEffects += 1;
		if (typeof input.fgAwayMs === "number" && input.fgAwayMs >= 0) {
			bucket.fgFlashes += 1;
			bucket.totalFgAwayMs += Math.max(0, Math.round(input.fgAwayMs));
		}
		bucket.totalLatencyMs += Math.max(0, Math.round(input.latencyMs));
		bucket.lastAt = now;
		this.buckets.set(key, bucket);
		this.evictIfNeeded();
		this.lastBucketKey = key;
		this.lastBucketAt = now;
		this.scheduleSave();
		return key;
	}
	/** Flag the immediately preceding recorded click as having no visible screen effect. */
	markLastNoEffect(maxAgeMs = 1e4) {
		if (!this.lastBucketKey || Date.now() - this.lastBucketAt > maxAgeMs) return false;
		const bucket = this.buckets.get(this.lastBucketKey);
		if (!bucket || bucket.action !== "click") return false;
		bucket.noEffects += 1;
		this.lastBucketKey = void 0;
		this.scheduleSave();
		return true;
	}
	/** Aggregate stats for an app + action + backend across control types (or a specific controlType if given). */
	aggregate(app, action, backend, controlType) {
		const targetApp = normApp(app);
		const targetCtrl = controlType ? normControl(controlType) : void 0;
		let attempts = 0, successes = 0, noEffects = 0, fgFlashes = 0, latency = 0;
		for (const b of this.buckets.values()) {
			if (b.app !== targetApp || b.action !== action || b.backend !== backend) continue;
			if (targetCtrl && b.controlType !== targetCtrl && b.controlType !== "*") continue;
			attempts += b.attempts;
			successes += b.successes;
			noEffects += b.noEffects;
			fgFlashes += b.fgFlashes;
			latency += b.totalLatencyMs;
		}
		const effectiveSuccesses = Math.max(0, successes - noEffects);
		return {
			attempts,
			successes,
			noEffects,
			fgFlashes,
			avgLatencyMs: attempts > 0 ? Math.round(latency / attempts) : 0,
			effectiveRate: attempts > 0 ? effectiveSuccesses / attempts : 1
		};
	}
	/**
	* Whether foreground coordinate clicks in `app` should bypass UIA point-click
	* and go straight to physical pointer clicks (e.g. Qt/Electron apps where UIA
	* InvokePattern repeatedly fails, has no visual effect, or blocks > 800 ms).
	*/
	shouldSkipUiaPointClick(app, controlType) {
		if (!app) return false;
		const uia = this.aggregate(app, "click", "uia", controlType);
		if (uia.attempts < MIN_SAMPLES) return false;
		if (uia.effectiveRate < .5) return true;
		if (uia.avgLatencyMs > 800 && uia.effectiveRate < .85) return true;
		return false;
	}
	/**
	* Preferred background click mechanism for `app`:
	* returns 'post_click' when UIA background clicks repeatedly fail on an app
	* where posted clicks succeed reliably, otherwise 'uia' or undefined (auto).
	*/
	preferredBgClick(app, controlType) {
		if (!app) return void 0;
		const uia = this.aggregate(app, "click", "uia", controlType);
		const post = this.aggregate(app, "click", "post_click", controlType);
		if (uia.attempts >= MIN_SAMPLES && uia.effectiveRate < .5 && post.attempts >= 2 && post.effectiveRate >= .75) return "post_click";
		if (uia.attempts >= MIN_SAMPLES && uia.effectiveRate >= .85 && uia.fgFlashes === 0) return "uia";
	}
	/** Compact per-app summary for diagnostics & bench inspection. */
	summary() {
		const byApp = /* @__PURE__ */ new Map();
		for (const b of this.buckets.values()) {
			const list = byApp.get(b.app) ?? [];
			const effectiveSuccesses = Math.max(0, b.successes - b.noEffects);
			list.push({
				app: b.app,
				controlType: b.controlType,
				action: b.action,
				backend: b.backend,
				attempts: b.attempts,
				successRate: b.attempts > 0 ? Number((b.successes / b.attempts).toFixed(2)) : 0,
				effectiveRate: b.attempts > 0 ? Number((effectiveSuccesses / b.attempts).toFixed(2)) : 0,
				avgLatencyMs: b.attempts > 0 ? Math.round(b.totalLatencyMs / b.attempts) : 0,
				fgFlashes: b.fgFlashes,
				avgFgAwayMs: b.fgFlashes > 0 ? Math.round(b.totalFgAwayMs / b.fgFlashes) : 0
			});
			byApp.set(b.app, list);
		}
		return [...byApp.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([app, buckets]) => {
			const skipUia = this.shouldSkipUiaPointClick(app);
			const bgPref = this.preferredBgClick(app);
			const uiaAgg = this.aggregate(app, "click", "uia");
			const cdpAgg = this.aggregate(app, "click", "cdp");
			return {
				app,
				recommendedClick: cdpAgg.attempts >= MIN_SAMPLES && cdpAgg.effectiveRate >= .85 ? "cdp" : skipUia ? "physical" : uiaAgg.attempts >= MIN_SAMPLES && uiaAgg.effectiveRate >= .85 ? "uia" : "auto",
				recommendedBgClick: bgPref ?? "auto",
				buckets: buckets.sort((a, b) => b.attempts - a.attempts)
			};
		});
	}
};
//#endregion
//#region lib/types/browser-host.js
function isBrowser(win) {
	return /^(?:chrome|msedge|firefox|brave|vivaldi|chromium)\.exe$/i.test(win.exe);
}
function httpOrigin(value) {
	try {
		const url = new URL(value);
		if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
	} catch {}
}
function isHarnessAddress(address, harnessUrl) {
	const expected = httpOrigin(harnessUrl);
	if (!address || !expected) return false;
	const actual = httpOrigin(address.includes("://") ? address : new URL(expected).protocol + "//" + address);
	if (!actual) return false;
	if (actual === expected) return true;
	const loopback = /* @__PURE__ */ new Set([
		"localhost",
		"127.0.0.1",
		"[::1]"
	]);
	const a = new URL(actual), b = new URL(expected);
	return loopback.has(a.hostname) && loopback.has(b.hostname) && a.protocol === b.protocol && a.port === b.port;
}
async function readBrowserTab(helper, win, details = false) {
	return await helper.call("browser_tab", {
		hwnd: win.hwnd,
		pid: win.pid,
		...details ? { details } : {}
	}, 2500).catch(() => null) ?? void 0;
}
function safeSharedBrowserKeys(combos) {
	return combos.every((combo) => {
		const key = combo.at(-1);
		if (key === void 0) return false;
		const modifiers = combo.slice(0, -1);
		if (modifiers.includes(17)) return modifiers.length === 1 && [
			65,
			67,
			86,
			88,
			89,
			90
		].includes(key);
		return modifiers.every((mod) => mod === 16) && ([
			8,
			9,
			13,
			27,
			32,
			33,
			34,
			35,
			36,
			37,
			38,
			39,
			40,
			46
		].includes(key) || key >= 48 && key <= 90);
	});
}
//#endregion
//#region lib/types/coords.js
/**
* The model only ever sees one coordinate space: pixels of the most recent
* screenshot of the current display. The plugin owns the conversion to
* physical virtual-screen pixels, so the model never does scale arithmetic.
*/
/** Screenshot size for a display: fit both limits, keep aspect, never upscale. */
function screenshotSize(display, limits) {
	const { width, height } = display;
	let scale = Math.min(1, limits.maxLongEdge / Math.max(width, height));
	if (width * height * scale * scale > limits.maxPixels) scale = Math.sqrt(limits.maxPixels / (width * height));
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale))
	};
}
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
/** Screenshot pixels → physical virtual-screen pixels. Throws when outside the image. */
function toPhysical(point, display, shot) {
	const { x, y } = point;
	if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Coordinates must be numbers.");
	if (x < 0 || y < 0 || x > shot.width || y > shot.height) throw new Error(`Coordinate (${x}, ${y}) is outside the screenshot (${shot.width}x${shot.height}). Use coordinates from the latest screenshot.`);
	const px = display.x + Math.round(x * display.width / shot.width);
	const py = display.y + Math.round(y * display.height / shot.height);
	return {
		x: Math.min(display.x + display.width - 1, px),
		y: Math.min(display.y + display.height - 1, py)
	};
}
/** Physical virtual-screen pixels → screenshot pixels (may fall outside for other displays). */
function toScreenshot(point, display, shot) {
	return {
		x: Math.round((point.x - display.x) * shot.width / display.width),
		y: Math.round((point.y - display.y) * shot.height / display.height)
	};
}
/** Screenshot-space region [x1, y1, x2, y2] → physical rect clamped to the display. */
function regionToPhysical(region, display, shot) {
	if (region.length !== 4) throw new Error("region must be [x1, y1, x2, y2].");
	const [x1, y1, x2, y2] = region;
	const a = toPhysical({
		x: Math.min(x1, x2),
		y: Math.min(y1, y2)
	}, display, shot);
	const b = toPhysical({
		x: Math.max(x1, x2),
		y: Math.max(y1, y2)
	}, display, shot);
	const width = b.x - a.x;
	const height = b.y - a.y;
	if (width < 4 || height < 4) throw new Error("region is too small; give a box at least a few pixels wide.");
	return {
		x: a.x,
		y: a.y,
		width,
		height
	};
}
/** Is a physical point on this display? */
function contains$1(display, point) {
	return point.x >= display.x && point.y >= display.y && point.x < display.x + display.width && point.y < display.y + display.height;
}
//#endregion
//#region lib/types/keys.js
/**
* xdotool-style key names (what the Anthropic computer tool and most models
* emit: "ctrl+shift+t", "Return", "super", "F5") mapped to Windows virtual-key
* codes. One combo is a list of VKs pressed in order and released in reverse.
*/
const NAMED$1 = {
	ctrl: 17,
	control: 17,
	lctrl: 162,
	rctrl: 163,
	control_l: 162,
	control_r: 163,
	shift: 16,
	lshift: 160,
	rshift: 161,
	shift_l: 160,
	shift_r: 161,
	alt: 18,
	menu: 18,
	lalt: 164,
	ralt: 165,
	alt_l: 164,
	alt_r: 165,
	option: 18,
	altgr: 165,
	win: 91,
	super: 91,
	meta: 91,
	cmd: 91,
	command: 91,
	windows: 91,
	super_l: 91,
	super_r: 92,
	lwin: 91,
	rwin: 92,
	return: 13,
	enter: 13,
	kp_enter: 13,
	tab: 9,
	iso_left_tab: 9,
	space: 32,
	spacebar: 32,
	backspace: 8,
	back: 8,
	delete: 46,
	del: 46,
	insert: 45,
	ins: 45,
	escape: 27,
	esc: 27,
	home: 36,
	end: 35,
	pageup: 33,
	page_up: 33,
	prior: 33,
	pgup: 33,
	pagedown: 34,
	page_down: 34,
	next: 34,
	pgdn: 34,
	left: 37,
	up: 38,
	right: 39,
	down: 40,
	arrowleft: 37,
	arrowup: 38,
	arrowright: 39,
	arrowdown: 40,
	capslock: 20,
	caps_lock: 20,
	numlock: 144,
	num_lock: 144,
	scrolllock: 145,
	scroll_lock: 145,
	print: 44,
	printscreen: 44,
	print_screen: 44,
	prtsc: 44,
	pause: 19,
	break: 19,
	apps: 93,
	contextmenu: 93,
	context_menu: 93,
	volumeup: 175,
	audioraisevolume: 175,
	xf86audioraisevolume: 175,
	volumedown: 174,
	audiolowervolume: 174,
	xf86audiolowervolume: 174,
	volumemute: 173,
	audiomute: 173,
	xf86audiomute: 173,
	medianext: 176,
	audionext: 176,
	xf86audionext: 176,
	mediaprev: 177,
	audioprev: 177,
	xf86audioprev: 177,
	mediaplaypause: 179,
	audioplay: 179,
	xf86audioplay: 179,
	playpause: 179,
	browserback: 166,
	browserforward: 167,
	browserrefresh: 168,
	kp_0: 96,
	kp_1: 97,
	kp_2: 98,
	kp_3: 99,
	kp_4: 100,
	kp_5: 101,
	kp_6: 102,
	kp_7: 103,
	kp_8: 104,
	kp_9: 105,
	kp_multiply: 106,
	kp_add: 107,
	kp_subtract: 109,
	kp_decimal: 110,
	kp_divide: 111,
	minus: 189,
	equal: 187,
	equals: 187,
	plus: 187,
	comma: 188,
	period: 190,
	dot: 190,
	slash: 191,
	backslash: 220,
	semicolon: 186,
	apostrophe: 222,
	quote: 222,
	grave: 192,
	backquote: 192,
	tilde: 192,
	bracketleft: 219,
	bracketright: 221,
	leftbracket: 219,
	rightbracket: 221
};
const PUNCT = {
	"-": 189,
	"=": 187,
	"+": 187,
	",": 188,
	".": 190,
	"/": 191,
	"\\": 220,
	";": 186,
	"'": 222,
	"`": 192,
	"[": 219,
	"]": 221
};
/** One key name to a VK code, or undefined when unknown. */
function keyCode(name) {
	if (name.length === 1) {
		const ch = name.toUpperCase();
		if (/[A-Z0-9]/.test(ch)) return ch.charCodeAt(0);
		return PUNCT[name];
	}
	const lower = name.toLowerCase();
	const fn = /^f([1-9]|1\d|2[0-4])$/.exec(lower);
	if (fn) return 111 + Number(fn[1]);
	return NAMED$1[lower] ?? NAMED$1[lower.replace(/[\s-]/g, "_")] ?? NAMED$1[lower.replace(/[\s_-]/g, "")];
}
/**
* Parse "ctrl+shift+t" or a space-separated sequence "ctrl+a Delete" into
* combos. A lone "+" is the plus key. Throws with the unknown name.
*/
function parseKeys(text) {
	const combos = [];
	const joined = text.trim().replace(/\b(page|print|caps|num|scroll)\s+(up|down|screen|lock)\b/gi, "$1$2");
	for (const chord of joined.split(/\s+/).filter(Boolean)) {
		const parts = chord === "+" ? ["+"] : chord.split(/(?<!^)\+(?!$)/);
		const combo = [];
		for (const part of parts) {
			const code = keyCode(part);
			if (code === void 0) throw new Error(`Unknown key "${part}" in "${chord}". Use names like ctrl, shift, alt, super, Return, Tab, Escape, Delete, Up, F5, a, 1.`);
			combo.push(code);
		}
		if (combo.length > 0) combos.push(combo);
	}
	if (combos.length === 0) throw new Error("No key given.");
	return combos;
}
/** Modifier names accepted by the `modifiers` parameter of click/scroll actions. */
function parseModifiers(text) {
	if (text === void 0 || text.trim() === "") return [];
	return parseKeys(text.replace(/\s+/g, "")).flat();
}
//#endregion
//#region lib/types/lease.js
/**
* Single-machine desktop control lease: prevents concurrent sessions / subagents
* from fighting over the mouse, keyboard, or shared Computer state (`lastMarks`,
* `seen`, `lastShot`). A session acquires the lease while acting and releases it
* immediately when its turn ends (or after `idleExpiryMs` of inactivity).
*/
var DesktopLease = class {
	idleExpiryMs;
	waitTimeoutMs;
	holder;
	waiters = [];
	tail = Promise.resolve();
	constructor(idleExpiryMs = 15e3, waitTimeoutMs = 4e3) {
		this.idleExpiryMs = idleExpiryMs;
		this.waitTimeoutMs = waitTimeoutMs;
	}
	expireIfIdle(now = Date.now()) {
		if (this.holder && this.holder.activeCalls === 0 && now - this.holder.lastActiveAt >= this.idleExpiryMs) {
			this.holder = void 0;
			this.wakeNext();
		}
	}
	/** Current active lease holder (if not expired). */
	current() {
		this.expireIfIdle();
		return this.holder ? { ...this.holder } : void 0;
	}
	/** Explicitly release the lease held by `session` (e.g. when a turn finishes). */
	release(session) {
		if (!this.holder || this.holder.session !== session) return;
		if (this.holder.activeCalls > 0) return;
		this.holder = void 0;
		this.wakeNext();
	}
	/** Acquire the desktop lease for `session`, waiting briefly if another session is finishing up. */
	async acquire(session, signal) {
		if (signal?.aborted) throw new Error("Cancelled.");
		const now = Date.now();
		this.expireIfIdle(now);
		if (!this.holder) {
			this.holder = {
				session,
				activeCalls: 1,
				acquiredAt: now,
				lastActiveAt: now
			};
			return;
		}
		if (this.holder.session === session) {
			this.holder.activeCalls++;
			this.holder.lastActiveAt = now;
			return;
		}
		const remainingIdle = this.holder.activeCalls === 0 ? Math.max(0, this.idleExpiryMs - (now - this.holder.lastActiveAt)) : this.waitTimeoutMs;
		const waitMs = Math.min(this.waitTimeoutMs, Math.max(50, remainingIdle));
		await new Promise((resolve, reject) => {
			const cleanup = (w) => {
				clearTimeout(w.timer);
				if (w.signal && w.onAbort) w.signal.removeEventListener("abort", w.onAbort);
				const idx = this.waiters.indexOf(w);
				if (idx >= 0) this.waiters.splice(idx, 1);
			};
			const waiter = {
				session,
				resolve: () => {
					cleanup(waiter);
					resolve();
				},
				reject: (err) => {
					cleanup(waiter);
					reject(err);
				},
				timer: setTimeout(() => {
					this.expireIfIdle();
					if (!this.holder || this.holder.session === session) {
						const t = Date.now();
						this.holder = this.holder ? {
							...this.holder,
							activeCalls: this.holder.activeCalls + 1,
							lastActiveAt: t
						} : {
							session,
							activeCalls: 1,
							acquiredAt: t,
							lastActiveAt: t
						};
						waiter.resolve();
						return;
					}
					waiter.reject(/* @__PURE__ */ new Error(`DESKTOP_BUSY: Session "${this.holder.session}" is currently controlling the desktop. Wait for it to finish before acting.`));
				}, waitMs),
				...signal ? { signal } : {}
			};
			if (signal) {
				waiter.onAbort = () => waiter.reject(/* @__PURE__ */ new Error("Cancelled."));
				signal.addEventListener("abort", waiter.onAbort, { once: true });
			}
			this.waiters.push(waiter);
		});
	}
	/** Run `fn` exclusively under `session`'s desktop lease, serializing overlapping calls. */
	async withLease(session, signal, fn) {
		await this.acquire(session, signal);
		const run = async () => {
			try {
				if (signal?.aborted) throw new Error("Cancelled.");
				return await fn();
			} finally {
				if (this.holder && this.holder.session === session) {
					this.holder.activeCalls = Math.max(0, this.holder.activeCalls - 1);
					this.holder.lastActiveAt = Date.now();
					if (this.holder.activeCalls === 0) this.expireIfIdle();
				}
			}
		};
		const prev = this.tail;
		let releaseTail;
		this.tail = new Promise((r) => {
			releaseTail = r;
		});
		await prev;
		try {
			return await run();
		} finally {
			releaseTail();
		}
	}
	wakeNext() {
		if (this.holder || this.waiters.length === 0) return;
		const next = this.waiters.shift();
		const now = Date.now();
		this.holder = {
			session: next.session,
			activeCalls: 1,
			acquiredAt: now,
			lastActiveAt: now
		};
		next.resolve();
	}
};
//#endregion
//#region lib/types/target.js
/**
* Finding a control by what it says instead of where it is. A batch can then
* act on things that were not on screen in the model's last screenshot (the
* item of a menu it is about to open, the button of a dialog about to appear),
* which is what lets one call cover a whole sequence.
*/
/** Words a model may put before the colon, and the control types they stand for. */
const ROLES = {
	button: ["Button", "SplitButton"],
	按钮: ["Button", "SplitButton"],
	menu: ["MenuItem", "Menu"],
	menuitem: ["MenuItem"],
	菜单: ["MenuItem", "Menu"],
	菜单项: ["MenuItem"],
	edit: ["Edit", "Document"],
	input: ["Edit", "Document"],
	textbox: ["Edit", "Document"],
	输入框: ["Edit", "Document"],
	文本框: ["Edit", "Document"],
	tab: ["TabItem"],
	标签: ["TabItem"],
	标签页: ["TabItem"],
	选项卡: ["TabItem"],
	link: ["Hyperlink"],
	链接: ["Hyperlink"],
	checkbox: ["CheckBox"],
	复选框: ["CheckBox"],
	radio: ["RadioButton"],
	单选: ["RadioButton"],
	单选框: ["RadioButton"],
	combo: ["ComboBox"],
	combobox: ["ComboBox"],
	下拉框: ["ComboBox"],
	item: [
		"ListItem",
		"TreeItem",
		"DataItem"
	],
	listitem: ["ListItem"],
	列表项: ["ListItem", "DataItem"],
	treeitem: ["TreeItem"],
	text: ["Text"],
	文本: ["Text"],
	文字: ["Text"]
};
/** "按钮:保存" → Button named 保存; a colon that is not after a known role stays part of the name.
*  "id:NavTasksButton" / "#NavTasksButton" → match the UIA AutomationId instead of the name. */
function parseTarget(target) {
	const text = target.trim();
	if (text.startsWith("#") && text.length > 1) return {
		automationId: text.slice(1).trim(),
		name: text
	};
	const byId = /^(?:id|automationid|自动化id)\s*[:：]\s*(.+)$/i.exec(text);
	if (byId) return {
		automationId: byId[1].trim(),
		name: text
	};
	const colon = text.search(/[:：]/);
	if (colon > 0) {
		const roles = ROLES[text.slice(0, colon).trim().toLowerCase().replace(/[\s_-]/g, "")];
		const name = text.slice(colon + 1).trim();
		if (roles && name !== "") return {
			role: roles[0],
			roles,
			name
		};
	}
	return { name: text };
}
/**
* Names as people read them: without the accelerator ("保存(S)", "&File"),
* the trailing ellipsis of commands that open a dialog, and case.
*/
function normalizeName(name) {
	return name.replace(/\s*[(（]&?[A-Za-z0-9][)）]/g, "").replace(/&(?=\S)/g, "").replace(/(\.{3}|…)\s*$/, "").replace(/\s+/g, " ").trim().toLowerCase();
}
const center = (el) => `${Math.round(el.x + el.width / 2)},${Math.round(el.y + el.height / 2)}`;
/**
* Pick the element a target means. An exact name beats a name that starts with
* the text, which beats one that merely contains it; within the best tier,
* enabled controls beat disabled ones and real controls beat static text.
* Several different places left after that is an ambiguity, not a guess.
*/
function matchTarget(elements, target) {
	const query = parseTarget(target);
	if (query.automationId) {
		const wantedId = query.automationId;
		const exact = elements.filter((el) => (el.automationId ?? "") === wantedId);
		const matches = exact.length > 0 ? exact : elements.filter((el) => (el.automationId ?? "").toLowerCase() === wantedId.toLowerCase());
		if (matches.length === 1) return {
			kind: "found",
			element: matches[0]
		};
		if (matches.length > 1) return {
			kind: "ambiguous",
			candidates: matches.slice(0, 8)
		};
	}
	const wanted = normalizeName(query.name);
	if (wanted === "") return {
		kind: "missing",
		suggestions: []
	};
	const pool = query.roles ? elements.filter((el) => query.roles.includes(el.role)) : elements;
	const tiers = [
		[],
		[],
		[]
	];
	for (const el of pool) {
		const name = normalizeName(el.name);
		if (name === "") continue;
		if (name === wanted) tiers[0].push(el);
		else if (name.startsWith(wanted)) tiers[1].push(el);
		else if (name.includes(wanted)) tiers[2].push(el);
	}
	let best = tiers.find((tier) => tier.length > 0);
	if (!best) return {
		kind: "missing",
		suggestions: suggest(elements, wanted)
	};
	const enabled = best.filter((el) => !el.disabled);
	if (enabled.length > 0) best = enabled;
	const controls = best.filter((el) => el.role !== "Text");
	if (controls.length > 0) best = controls;
	const places = /* @__PURE__ */ new Map();
	for (const el of best) if (!places.has(center(el))) places.set(center(el), el);
	const unique = [...places.values()].filter((el, _index, all) => !all.some((other) => other !== el && contains(other, el)));
	if (unique.length === 1) return {
		kind: "found",
		element: unique[0]
	};
	return {
		kind: "ambiguous",
		candidates: unique.slice(0, 8)
	};
}
/** `outer` strictly encloses `inner`: keep the inner, more specific one. */
function contains(inner, outer) {
	return outer !== inner && outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height && (outer.width > inner.width || outer.height > inner.height);
}
/** Names worth offering when nothing matched: those sharing characters first, then whatever is there. */
function suggest(elements, wanted) {
	const names = [...new Set(elements.filter((el) => el.role !== "Text" && el.name.trim() !== "").map((el) => el.name.trim()))];
	const chars = new Set(wanted);
	const score = (name) => [...new Set(normalizeName(name))].filter((char) => chars.has(char)).length;
	return names.sort((a, b) => score(b) - score(a)).slice(0, 12);
}
//#endregion
//#region lib/types/text.js
/**
* Split text for streamed entry: paste block by block so the user watches it
* appear, while each block still goes in literally (typing Markdown key by key
* into Typora / Obsidian / Word trips their auto-formatting).
*
* Blocks end after a blank-line separator, never inside a ``` / ~~~ fence and
* never inside a paragraph (a half-pasted **bold** or link may not re-render).
* Text with no blank line at all (a story written one paragraph per line) is
* split at its line ends instead, or it would go in as a single block; a table
* keeps its rows together. Joining the blocks gives back the original text exactly.
*/
function splitBlocks(text, minChars = 80) {
	const lines = text.split(/(?<=\n)/);
	const byLine = !/\n[ \t]*\r?\n/.test(text) && !/^\s*(```|~~~|\|)/m.test(text);
	const blocks = [];
	let current = "";
	let fence;
	let previousBlank = false;
	for (const line of lines) {
		const bare = line.replace(/\r?\n$/, "");
		const marker = /^\s*(```+|~~~+)/.exec(bare)?.[1];
		if (marker !== void 0) {
			if (fence === void 0) fence = marker[0].repeat(marker.length);
			else if (marker.startsWith(fence)) fence = void 0;
		}
		const blank = bare.trim() === "";
		if (fence === void 0 && !blank && (previousBlank || byLine && current !== "") && current.length >= minChars) {
			blocks.push(current);
			current = "";
		}
		current += line;
		if (marker === void 0 || fence !== void 0) previousBlank = blank && fence === void 0;
		else previousBlank = false;
	}
	if (current !== "") blocks.push(current);
	return blocks;
}
/** Pieces of at most ~`size` characters, broken after whitespace where possible (for paced typing). */
function typingPieces(text, size = 60) {
	const out = [];
	let rest = text;
	while (rest.length > size) {
		let cut = Math.max(rest.lastIndexOf(" ", size), rest.lastIndexOf("\n", size));
		if (cut < size / 2) cut = size;
		else cut += 1;
		if (/[\uD800-\uDBFF]/.test(rest[cut - 1] ?? "")) cut += 1;
		out.push(rest.slice(0, cut));
		rest = rest.slice(cut);
	}
	if (rest !== "") out.push(rest);
	return out;
}
/**
* Small Unicode-safe chunks for visible streaming text entry (e.g. in a watched
* browser tab or interactive desktop field), bounded to at most `maxSteps` steps
* so long replies still finish swiftly without dumping everything in one flash.
*/
function streamChunks(text, maxSteps = 60) {
	if (text === "") return [];
	const chars = Array.from(text);
	if (chars.length <= 4) return [text];
	const step = Math.max(2, Math.ceil(chars.length / Math.max(1, maxSteps)));
	const out = [];
	for (let i = 0; i < chars.length; i += step) out.push(chars.slice(i, i + step).join(""));
	return out;
}
//#endregion
//#region lib/types/ui-diff.js
const MAX_SNAPSHOTS = 32;
const MAX_AGE_MS = 12e4;
function scopeKey(scope) {
	if (typeof scope === "number") return `default\x00${scope}\x000\x00default`;
	return `${scope.sessionId}\x00${scope.hwnd}\x00${scope.pid ?? 0}\x00${scope.queryProfile ?? "default"}`;
}
function baseKey(el) {
	if (el.runtimeId && el.runtimeId.trim() !== "") return `rt:${el.runtimeId.trim()}`;
	if (el.automationId && el.automationId.trim() !== "") return `id:${el.role}:${el.automationId.trim()}`;
	const bx = Math.round(el.x / 32);
	const by = Math.round(el.y / 32);
	return `rn:${el.role}:${el.name}:${bx}:${by}`;
}
function indexElements(elements) {
	const counts = /* @__PURE__ */ new Map();
	const out = /* @__PURE__ */ new Map();
	for (const el of elements) {
		const raw = baseKey(el);
		const occ = counts.get(raw) ?? 0;
		counts.set(raw, occ + 1);
		out.set(occ === 0 ? raw : `${raw}#${occ}`, el);
	}
	return out;
}
function describeChanges(prev, next) {
	const diffs = [];
	if (prev.name !== next.name) diffs.push(`name: "${prev.name.slice(0, 30)}" -> "${next.name.slice(0, 30)}"`);
	if (prev.value !== next.value) diffs.push(`value: "${String(prev.value ?? "").slice(0, 30)}" -> "${String(next.value ?? "").slice(0, 30)}"`);
	if (prev.checked !== next.checked) diffs.push(`${prev.checked ? "checked" : "unchecked"} -> ${next.checked ? "checked" : "unchecked"}`);
	if (prev.disabled !== next.disabled) diffs.push(next.disabled ? "disabled" : "enabled");
	if (Math.abs(prev.x - next.x) > 8 || Math.abs(prev.y - next.y) > 8 || Math.abs(prev.width - next.width) > 8 || Math.abs(prev.height - next.height) > 8) diffs.push("moved");
	return diffs;
}
var UiDiffTracker = class {
	snapshots = /* @__PURE__ */ new Map();
	/** Record a full snapshot as the latest baseline for `scope` without computing a diff. */
	record(scope, title, elements) {
		this.store(scope, title, indexElements(elements));
	}
	/** Compute the incremental delta against the last snapshot of `scope`, updating the stored baseline. */
	diff(scope, title, elements) {
		const now = Date.now();
		const key = scopeKey(scope);
		const nextKeyed = indexElements(elements);
		const prev = this.snapshots.get(key);
		if (!prev || now - prev.at > MAX_AGE_MS) {
			this.store(scope, title, nextKeyed, now);
			return {
				isBaseline: true,
				titleChanged: false,
				added: [...elements],
				changed: [],
				removed: [],
				unchangedCount: 0
			};
		}
		const added = [];
		const changed = [];
		const removed = [];
		let unchangedCount = 0;
		for (const [elKey, nextEl] of nextKeyed) {
			const prevEl = prev.keyed.get(elKey);
			if (!prevEl) {
				added.push(nextEl);
				continue;
			}
			const diffs = describeChanges(prevEl, nextEl);
			if (diffs.length > 0) changed.push({
				element: nextEl,
				changes: diffs
			});
			else unchangedCount++;
		}
		for (const [elKey, prevEl] of prev.keyed) if (!nextKeyed.has(elKey)) removed.push(prevEl);
		const titleChanged = prev.title !== title;
		const previousTitle = titleChanged ? prev.title : void 0;
		this.store(scope, title, nextKeyed, now);
		return {
			isBaseline: false,
			titleChanged,
			...previousTitle !== void 0 ? { previousTitle } : {},
			added,
			changed,
			removed,
			unchangedCount
		};
	}
	/** Remove cached snapshots for a disposed session so memory stays bounded. */
	clearSession(sessionId) {
		for (const [key, snap] of this.snapshots) if (snap.sessionId === sessionId) this.snapshots.delete(key);
	}
	clear(hwnd) {
		if (hwnd === void 0) {
			this.snapshots.clear();
			return;
		}
		for (const [key, snap] of this.snapshots) if (snap.hwnd === hwnd) this.snapshots.delete(key);
	}
	store(scope, title, keyed, now = Date.now()) {
		const key = scopeKey(scope);
		const sessionId = typeof scope === "number" ? "default" : scope.sessionId;
		const hwnd = typeof scope === "number" ? scope : scope.hwnd;
		this.snapshots.delete(key);
		this.snapshots.set(key, {
			sessionId,
			hwnd,
			at: now,
			title,
			keyed
		});
		while (this.snapshots.size > MAX_SNAPSHOTS) {
			const oldest = this.snapshots.keys().next().value;
			if (oldest !== void 0) this.snapshots.delete(oldest);
			else break;
		}
	}
};
//#endregion
//#region lib/types/collab.js
/**
* Collaboration on the screen itself:
* - sketch: the user circles things on an ink layer and adds a note; the agent
*   gets a screenshot with the strokes painted in, each stroke's box in that
*   screenshot's coordinates, and the text inside it.
* - show_user: the agent circles something for the user with a short note and,
*   if the step is the user's (a password, a choice, a CAPTCHA), waits for them.
*/
const MAX_STROKES = 12;
const MAX_POINTS = 4e3;
function parseSketch(data) {
	if (!data) return void 0;
	const note = typeof data.note === "string" ? data.note.trim().slice(0, 2e3) : "";
	const strokes = [];
	if (Array.isArray(data.strokes)) for (const raw of data.strokes.slice(0, MAX_STROKES)) {
		if (!Array.isArray(raw)) continue;
		const flat = raw.slice(0, MAX_POINTS * 2).map(Number);
		if (flat.length < 2 || flat.some((n) => !Number.isFinite(n))) continue;
		strokes.push(flat.length % 2 === 0 ? flat : flat.slice(0, -1));
	}
	if (note === "" && strokes.length === 0) return void 0;
	const noGo = Array.isArray(data.nogo) ? [...new Set(data.nogo.map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < strokes.length))] : [];
	return noGo.length > 0 ? {
		note,
		strokes,
		noGo
	} : {
		note,
		strokes
	};
}
/** Physical bounding box of one flat stroke. */
function strokeBounds(flat) {
	let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
	for (let i = 0; i + 1 < flat.length; i += 2) {
		const x = flat[i], y = flat[i + 1];
		if (x < x1) x1 = x;
		if (y < y1) y1 = y;
		if (x > x2) x2 = x;
		if (y > y2) y2 = y;
	}
	return {
		x: x1,
		y: y1,
		width: x2 - x1,
		height: y2 - y1
	};
}
/** The card's one-line summary of what the user sent. */
function sketchStep(sketch) {
	const zones = sketch.noGo?.length ?? 0;
	const marks = sketch.strokes.length - zones;
	const parts = [];
	if (marks > 0) parts.push(`圈了 ${marks} 处`);
	if (zones > 0) parts.push(`划了 ${zones} 个禁区`);
	const what = parts.length > 0 ? `你${parts.join("、")}` : "你";
	return sketch.note ? `${what}：${sketch.note}` : what;
}
/** The steering message the agent reads (an image block follows it when the model has vision). */
function sketchMessage(sketch, circles, vision, size) {
	const lines = [];
	const noGo = new Set(sketch.noGo ?? []);
	if (circles.length > 0) {
		const zones = circles.filter((_, i) => noGo.has(i)).length;
		const marks = circles.length - zones;
		const parts = [];
		if (marks > 0) parts.push(`${marks} orange numbered mark${marks > 1 ? "s" : ""}`);
		if (zones > 0) parts.push(`${zones} red no-go zone${zones > 1 ? "s" : ""}`);
		lines.push(`[On-screen feedback] The user paused computer use and drew ${parts.join(" and ")} on the screen to show you something.`);
	} else lines.push("[On-screen feedback] The user paused computer use to tell you something.");
	lines.push(sketch.note ? `Their note: "${sketch.note}"` : "They wrote no note: the marked area is what they want you to look at or act on next.");
	for (const [index, c] of circles.entries()) {
		if (noGo.has(index)) {
			const where = c.offscreen ? "on another display" : `[${c.box.join(", ")}]`;
			lines.push(`- Mark ${index + 1} (red, NO-GO zone): ${where}${c.text ? `; text inside: "${c.text}"` : ""}. Do not click, type or scroll there for the rest of this turn (such actions are blocked).`);
			continue;
		}
		const kind = c.dot ? "tap at" : "circle around";
		const where = c.offscreen ? "on another display (switch_display to see it)" : c.dot ? `[${Math.round((c.box[0] + c.box[2]) / 2)}, ${Math.round((c.box[1] + c.box[3]) / 2)}]` : `[${c.box.join(", ")}]`;
		const text = c.text ? `; text inside: "${c.text}"` : "";
		lines.push(`- Mark ${index + 1}: ${kind} ${where}${text}`);
	}
	if (circles.length > 0) lines.push(vision && size ? `The attached ${size.width}x${size.height} screenshot (with their marks painted in) is now your latest screenshot: its pixel coordinates are valid for your next actions. Marks are not on the real screen.` : "Coordinates are pixels of your screenshot space; take a screenshot before clicking if you need to see the area.");
	lines.push("Follow this before continuing your plan; if it is unclear, ask in chat.");
	return lines.join("\n");
}
/**
* The content blocks of the user message a sketch becomes: the text (always,
* even if the screenshot fails, so the note is never lost) and, for vision
* models, the screenshot with the marks painted in.
*/
async function sketchContent(host, sketch, vision) {
	let circles = [];
	let image;
	let size;
	if (sketch.strokes.length > 0) try {
		const view = await host.sketchView(sketch.strokes, sketch.noGo);
		circles = view.circles;
		size = {
			width: view.shot.width,
			height: view.shot.height
		};
		if (vision) image = await host.saveImage(view.shot);
	} catch (error) {
		host.log(`sketch: screenshot failed, sending the note only: ${String(error)}`);
	}
	const content = [{
		type: "text",
		text: sketchMessage(sketch, circles, vision && image !== void 0, size)
	}];
	if (image !== void 0) content.push({
		type: "image",
		attachment: image
	});
	return content;
}
/** Physical rectangles of the strokes drawn with the no-go pen (a tap or thin line still covers an area). */
function noGoRects(sketch) {
	const rects = [];
	for (const index of sketch.noGo ?? []) {
		const flat = sketch.strokes[index];
		if (!flat || flat.length < 2) continue;
		const b = strokeBounds(flat);
		const padX = Math.max(0, (40 - b.width) / 2), padY = Math.max(0, (40 - b.height) / 2);
		rects.push({
			x: Math.round(b.x - padX),
			y: Math.round(b.y - padY),
			width: Math.round(b.width + 2 * padX),
			height: Math.round(b.height + 2 * padY)
		});
	}
	return rects;
}
function insideZone(point, zone) {
	return point.x >= zone.x && point.x < zone.x + zone.width && point.y >= zone.y && point.y < zone.y + zone.height;
}
const CJK = /[　-鿿＀-￯]/;
/**
* The text one OCR pass over a larger area found inside `rect`: whole lines
* whose box lies in it, and of the lines crossing its edge only the words
* whose centre is inside.
*/
function ocrTextIn(lines, rect) {
	const out = [];
	const centre = (b) => ({
		x: b.x + b.width / 2,
		y: b.y + b.height / 2
	});
	for (const line of lines) {
		if (line.x >= rect.x && line.y >= rect.y && line.x + line.width <= rect.x + rect.width && line.y + line.height <= rect.y + rect.height) {
			out.push(line.text);
			continue;
		}
		if (!insideZone({
			x: centre(line).x,
			y: centre(line).y
		}, {
			x: rect.x - line.width,
			y: rect.y,
			width: rect.width + 2 * line.width,
			height: rect.height
		})) continue;
		const words = (line.words ?? []).filter((w) => insideZone(centre(w), rect)).map((w) => w.text);
		if (words.length === 0) continue;
		out.push(words.join(words.some((w) => CJK.test(w)) ? "" : " "));
	}
	return out.join(" ").replace(/\s+/g, " ").trim();
}
/** The steering message after the user demonstrated a step (an image block follows it when the model has vision). */
function demoMessage(actions, vision, size) {
	const lines = ["[Demonstration] The user paused you and showed you how to do this step themselves."];
	if (actions.length > 0) {
		lines.push("What they did, in order (screenshot coordinates; typed text itself is not recorded):");
		lines.push(...actions);
	} else lines.push("No clicks were recorded (they may have used only the keyboard): look at the screen to see what changed.");
	lines.push(vision && size ? `The attached ${size.width}x${size.height} screenshot shows the screen after their demonstration and is now your latest screenshot.` : "Take a screenshot to see the screen after their demonstration.");
	lines.push("Continue the task the way they showed (do not undo it). If it is a routine worth repeating, offer to save it with app_skill save_macro.");
	return lines.join("\n");
}
/** What the agent reads after the user answered a show_user choice. */
function pickResult(answer, labels, choices, ms) {
	const secs = `after ${Math.max(1, Math.round(ms / 1e3))} s`;
	const note = answer.note ? ` and wrote: "${answer.note}"` : "";
	if (answer.index >= 0 && answer.index < choices.length) {
		const label = labels[answer.index] ? ` ${labels[answer.index]}` : "";
		return `The user picked choice ${answer.index + 1}${label} (${choices[answer.index]}) ${secs}${note}. Go on with that one.`;
	}
	if (answer.note) return `The user picked none of the choices ${secs}${note}. Follow what they wrote.`;
	return `The user dismissed the choice ${secs} (none fits). Ask in chat what they want instead of guessing.`;
}
//#endregion
//#region lib/types/overlay.js
/**
* The "AI is controlling your computer" indicator and the user's controls:
* an orange glow around every display plus a status pill, both excluded from
* screenshots. Shown on the first action of a run, hidden when that agent
* goes idle. A physical Esc pauses / resumes, the stop button cancels the
* agent, and typing on the keyboard makes the agent wait. While controlling,
* the DeepSeek Harness window can shrink into an always-on-top card.
*/
const MAX_USER_ACTIONS = 20;
const MAX_DEMO_ACTIONS = 60;
/** Longest the agent waits for the user's feedback to be delivered (screenshot + OCR). */
const HOLD_MAX_MS = 2e4;
function parseUserAction(raw) {
	const kind = raw.kind;
	if (kind !== "click" && kind !== "double_click" && kind !== "scroll" && kind !== "type") return void 0;
	const out = {
		at: Date.now(),
		kind
	};
	if (raw.button === "left" || raw.button === "right" || raw.button === "middle") out.button = raw.button;
	if (raw.direction === "up" || raw.direction === "down" || raw.direction === "left" || raw.direction === "right") out.direction = raw.direction;
	if (typeof raw.x === "number" && Number.isFinite(raw.x)) out.x = Math.round(raw.x);
	if (typeof raw.y === "number" && Number.isFinite(raw.y)) out.y = Math.round(raw.y);
	if (typeof raw.exe === "string" && raw.exe.trim() !== "") out.exe = raw.exe.trim();
	if (typeof raw.title === "string" && raw.title.trim() !== "") out.title = raw.title.trim().slice(0, 80);
	if (typeof raw.role === "string" && raw.role.trim() !== "") out.role = raw.role.trim();
	if (typeof raw.name === "string" && raw.name.trim() !== "") out.name = raw.name.trim().slice(0, 60);
	if (raw.password === true) out.password = true;
	if (typeof raw.keys === "number" && Number.isFinite(raw.keys)) out.keys = Math.max(1, Math.round(raw.keys));
	return out;
}
function userActionCardSummary(a) {
	const target = a.password ? "密码框" : a.name ? `「${a.name.slice(0, 16)}」` : a.role ? a.role : a.exe ?? "桌面";
	if (a.kind === "double_click") return `你双击了 ${target}`;
	if (a.kind === "click") return `你${a.button === "right" ? "右键" : a.button === "middle" ? "中键" : "点击"}了 ${target}`;
	if (a.kind === "scroll") return `你滚动了 ${a.exe ?? "页面"}`;
	return `你在 ${target} 输入了文字`;
}
/** Markdown reduced to one plain line for the progress card. */
function plainLine(text) {
	return text.replace(/```[\s\S]*?(```|$)/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "").replace(/(\*\*|__|`|~~)/g, "").replace(/\s+/g, " ");
}
/** Friendly names of common tools on the card's activity line. */
const TOOL_NAMES = {
	computer: "操作电脑",
	computer_batch: "批量操作",
	open_application: "打开应用",
	windows: "窗口",
	ui_elements: "读取界面元素",
	clipboard: "剪贴板",
	request_access: "请求授权",
	pwsh: "运行命令",
	bash: "运行命令",
	shell: "运行命令",
	read: "读取文件",
	write: "写入文件",
	edit: "编辑文件",
	web_search: "搜索网页",
	web_fetch: "读取网页",
	todo_write: "更新待办"
};
/**
* Reply text hands focus back to DeepSeek Harness only once it keeps streaming on its own:
* this long after the first reply character with no reasoning or tool call in between, and
* at least REPLY_HANDOFF_CHARS long. A sentence or two before the next tool call does not
* flip the window back and forth. A reply this long hands over at once.
*/
const REPLY_HANDOFF_MS = 2200;
/** How long the "done" card stays up after a run (longer while the pointer rests on it). */
const FINISH_HOLD_MS = 4e3;
/**
* Fallback only (the host normally reports the agent going idle): hide after
* this long without any sign of life from the agent. Model output and tool
* starts of any plugin count, so a slow shell command does not end the run.
*/
const IDLE_HIDE_MS = 6e5;
/**
* The agent stays busy but has stopped operating the computer (it looked at the screen once and went on with
* other tools): the glow and the card go after this long without a computer action, or sooner once it has
* started this many tools of other plugins in a row. The next computer action brings them back.
*/
const UNUSED_HIDE_MS = 9e4;
const UNUSED_AFTER_TOOLS = 3;
/** A wait starting within this long after the previous one ended continues its count. */
const WAIT_CHAIN_MS = 2e4;
/** A pause longer than this ends the tool call with a message for the model. */
const MAX_PAUSE_MS = 15e5;
/** Card rectangle in the bottom-right corner of a display's work area. */
function cardRect(display) {
	const scale = display.dpi / 96;
	const margin = Math.round(16 * scale);
	const width = Math.round(Math.min(Math.max(display.workWidth * .28, 400 * scale), 560 * scale, display.workWidth - 2 * margin));
	const height = Math.round(Math.min(display.workHeight * .66, display.workHeight - 2 * margin));
	return {
		x: display.workX + display.workWidth - width - margin,
		y: display.workY + display.workHeight - height - margin,
		width,
		height
	};
}
const CONTROL_STOPPED_MESSAGE = "The user stopped computer control and returned to DeepSeek Harness. Do not perform further desktop actions unless the user asks again; summarize your progress and reply in DeepSeek Harness.";
var OverlayController = class {
	helper;
	settings;
	log;
	iconPath;
	agent;
	visible = false;
	idleTimer;
	unusedTimer;
	otherTools = 0;
	layout;
	boundHost;
	webHosts = /* @__PURE__ */ new Map();
	workTab;
	runId = 0;
	ending;
	starting;
	helperLost = false;
	reattaching;
	stopping = false;
	waitSkippers = /* @__PURE__ */ new Set();
	lastWait;
	stoppedAgents = /* @__PURE__ */ new WeakSet();
	controlAbort;
	/** Progress card lines: host-provided reasoning, brief mid-turn reply, and recent operations. */
	streamAgent;
	thinking = "";
	reply = "";
	/** Recent steps (tool actions), oldest first. */
	steps = [];
	/** Steps this run in all (the list keeps only the last few). */
	stepTotal = 0;
	pushTimer;
	/** Pending hand-back to DSH while a reply streams (see REPLY_HANDOFF_MS). */
	replyTimer;
	/** An instruction the user typed into the progress card. */
	onMessage;
	/** Marks the user drew on the ink layer (with their note). */
	onSketch;
	/** The user finished demonstrating a step: their actions, in order. */
	onDemo;
	/** Areas (physical px) the user marked off-limits for the rest of this turn. */
	noGoZones = [];
	/** Feedback being delivered: the agent waits as if paused until it is in its queue. */
	holds = 0;
	/** Said to the agent by the action that waited for that feedback. */
	feedbackNote = "";
	/** Recording of a demonstration in progress (undefined when none). */
	demoActions;
	/** The user's answer to the last pick layer. */
	lastPick;
	/** Called when control starts (before the first action), e.g. to remember the window layout. */
	onStart;
	onRelease;
	/** Opacity the card was last given, to apply setting changes while it floats. */
	cardOpacity = 100;
	/** Paused by Esc or the pill; actions wait until resumed. */
	paused = false;
	/** When the user last typed or clicked physically while the overlay was up (ms epoch). */
	lastUserInput = 0;
	/** Which physical key/action that was, for the log. */
	lastUserKey = "";
	/** Bounded sanitized ring buffer of physical user actions since the model last saw them. */
	userActions = [];
	constructor(helper, settings, log, iconPath = "") {
		this.helper = helper;
		this.settings = settings;
		this.log = log;
		this.iconPath = iconPath;
		helper.onEvent((event) => {
			if (event.event === "helper_exit") {
				if (!this.visible || this.stopping) {
					this.helperLost = false;
					return;
				}
				this.helperLost = true;
				this.log(`computer-use helper exited while overlay was active (${event.reason ?? "unknown"}); restoring overlay`);
				this.reattachOverlay();
				return;
			}
			if (event.event === "stop") this.stopControl(event.reason ?? "user");
			else if (event.event === "skip_wait") this.skipActiveWaits();
			else if (event.event === "pause") this.paused = true;
			else if (event.event === "open_host") this.end(this.agent, true);
			else if (event.event === "resume") this.paused = false;
			else if (event.event === "user_input") {
				this.lastUserInput = Date.now();
				this.lastUserKey = event.reason ?? "";
			} else if (event.event === "user_action" && event.data) {
				const parsed = parseUserAction(event.data);
				if (!parsed) return;
				this.lastUserInput = parsed.at;
				this.lastUserKey = parsed.kind;
				this.recordUserAction(parsed);
				this.step(userActionCardSummary(parsed));
			} else if (event.event === "pick") {
				const d = event.data ?? {};
				const index = Number.isInteger(Number(d.index)) ? Number(d.index) : -1;
				this.lastPick = {
					index,
					label: typeof d.label === "string" ? d.label : "",
					note: typeof d.note === "string" ? d.note.trim().slice(0, 500) : ""
				};
				this.step(index >= 0 ? `你选了 ${index + 1}${this.lastPick.label ? ` ${this.lastPick.label}` : ""}` : this.lastPick.note ? `你：${this.lastPick.note}` : "你选了「都不是」");
			} else if (event.event === "demo_start") {
				this.userActions = [];
				this.demoActions = [];
				this.step("你开始示范");
			} else if (event.event === "demo_done") {
				const agent = this.agent;
				this.holdWhile(async () => {
					await new Promise((resolve) => setTimeout(resolve, 400));
					const actions = this.demoActions ?? [];
					this.demoActions = void 0;
					this.step(`你示范了 ${actions.length} 步`);
					if (agent) await this.onDemo?.(agent, actions);
				}, "The user demonstrated this step; the demonstration follows as a user message: continue their way.");
			} else if (event.event === "sketch") {
				const agent = this.agent;
				const sketch = parseSketch(event.data);
				if (!agent || !sketch) return;
				this.step(sketchStep(sketch));
				const zones = noGoRects(sketch);
				if (zones.length > 0) this.setNoGo([...this.noGoZones, ...zones]);
				this.holdWhile(() => this.onSketch?.(agent, sketch), "The user sent on-screen feedback; it follows as a user message: act on it first.");
			} else if (event.event === "message" && event.reason) {
				const agent = this.agent;
				if (!agent) return;
				this.step(`你：${event.reason}`);
				this.onMessage?.(agent, event.reason);
			}
		});
	}
	/** Whether the user stopped computer control for this agent's current turn. */
	isControlStopped(agent) {
		return Boolean(agent && typeof agent === "object" && this.stoppedAgents.has(agent));
	}
	/** Clear the per-turn control-stopped guard once the agent finishes its turn. */
	clearControlStopped(agent) {
		if (agent && typeof agent === "object") this.stoppedAgents.delete(agent);
	}
	/** Wake any active `wait` action early when the user clicks "跳过等待". */
	skipActiveWaits() {
		if (this.waitSkippers.size === 0) return;
		const skippers = [...this.waitSkippers];
		this.waitSkippers.clear();
		this.log("computer use wait skipped early by the user");
		this.step("已跳过等待，立即继续");
		for (const skip of skippers) try {
			skip();
		} catch {}
	}
	/** Register an active wait so the Pet card / pill exposes the "跳过等待" button. */
	/**
	* `chain` names what is being waited for (the screen, a browser tab). A wait
	* that follows another on the same thing with no other action in between
	* (see breakWaitChain) keeps the pill's seconds counting instead of restarting.
	*/
	beginWait(signal, chain) {
		const continued = chain !== void 0 && this.lastWait?.chain === chain && Date.now() - this.lastWait.endedAt < WAIT_CHAIN_MS;
		const ctrl = new AbortController();
		let wasSkipped = false;
		let wasStopped = false;
		let closed = false;
		const onParentAbort = () => ctrl.abort(signal.reason);
		const controlSignal = this.controlAbort?.signal;
		const onControlAbort = () => {
			wasStopped = true;
			ctrl.abort("control_stopped");
		};
		const skip = () => {
			if (closed || signal.aborted || wasStopped) return;
			wasSkipped = true;
			ctrl.abort("skip_wait");
		};
		if (signal.aborted) ctrl.abort(signal.reason);
		else signal.addEventListener("abort", onParentAbort, { once: true });
		if (controlSignal?.aborted) onControlAbort();
		else controlSignal?.addEventListener("abort", onControlAbort, { once: true });
		this.waitSkippers.add(skip);
		const ready = this.helper.call("overlay_waiting", {
			waiting: true,
			...continued ? { continued: true } : {}
		}, 2e3).then(() => {}, () => {});
		return {
			signal: ctrl.signal,
			ready,
			skipped: () => wasSkipped && !signal.aborted && !wasStopped,
			controlStopped: () => wasStopped,
			done: () => {
				if (closed) return;
				closed = true;
				this.lastWait = chain !== void 0 && !wasSkipped ? {
					chain,
					endedAt: Date.now()
				} : void 0;
				this.waitSkippers.delete(skip);
				signal.removeEventListener("abort", onParentAbort);
				controlSignal?.removeEventListener("abort", onControlAbort);
				if (this.waitSkippers.size === 0) this.helper.call("overlay_waiting", { waiting: false }).catch(() => {});
			}
		};
	}
	/** Any action other than waiting or looking: the next wait counts from zero again. */
	breakWaitChain() {
		this.lastWait = void 0;
	}
	/** Mark that the computer-use tool finished and we are now waiting for the LLM API response. */
	awaitingModel(agent) {
		if (!this.visible || this.paused || this.stopping) return;
		if (agent !== void 0 && this.agent !== void 0 && agent !== this.agent) return;
		this.thinking = "";
		this.reply = "";
		this.helper.call("overlay_phase", { phase: "llm" }).catch(() => {});
	}
	/** Immediately show "正在输入" in the pet bar / card (no debounce) while text is being entered. */
	beginTyping(detail = "") {
		if (!this.visible || this.paused || this.stopping) return;
		const clean = plainLine(detail).trim().slice(0, 40);
		this.helper.call("overlay_phase", {
			phase: "typing",
			...clean ? { detail: clean } : {}
		}).catch(() => {});
	}
	/** Restore normal tool phase after text entry completes. */
	endTyping() {
		if (!this.visible || this.paused || this.stopping) return;
		this.helper.call("overlay_phase", { phase: "tool" }).catch(() => {});
	}
	recordUserAction(action) {
		const buffer = this.demoActions ?? this.userActions;
		const limit = this.demoActions ? MAX_DEMO_ACTIONS : MAX_USER_ACTIONS;
		const prev = buffer.at(-1);
		if (action.kind === "type" && prev?.kind === "type" && prev.exe === action.exe && prev.role === action.role && prev.name === action.name && action.at - prev.at < 8e3) {
			prev.keys = (prev.keys ?? 1) + (action.keys ?? 1);
			prev.at = action.at;
			return;
		}
		if (action.kind === "double_click" && prev?.kind === "click" && prev.button === "left" && action.at - prev.at <= 700 && prev.x !== void 0 && action.x !== void 0 && Math.abs(prev.x - action.x) <= 8 && prev.y !== void 0 && action.y !== void 0 && Math.abs(prev.y - action.y) <= 8) {
			buffer[buffer.length - 1] = action;
			return;
		}
		buffer.push(action);
		if (buffer.length > limit) buffer.shift();
	}
	/** Whether the user has performed physical mouse/keyboard actions not yet reported to the model. */
	hasUserActions() {
		return this.userActions.length > 0;
	}
	/** Return and clear buffered user takeover actions so the model receives them once. */
	drainUserActions() {
		if (this.userActions.length === 0) return [];
		const items = this.userActions;
		this.userActions = [];
		return items;
	}
	/** The agent currently driving the computer, if any. */
	get controller() {
		return this.agent;
	}
	/** Did the user type after `since`? */
	userTypedSince(since) {
		return this.lastUserInput > since;
	}
	/**
	* Hold the next action while the user has paused (Esc) or is typing.
	* Returns whether it had to wait, so the caller can re-check the screen.
	*/
	async yieldToUser(signal, waitForTyping) {
		const idleMs = this.settings().userIdleMs;
		const typing = () => waitForTyping && Date.now() - this.lastUserInput < idleMs;
		if (!this.paused && this.holds === 0 && !typing()) return false;
		if (!this.paused) this.log(`computer use waits: the user is typing (${this.lastUserKey})`);
		const started = Date.now();
		while (this.paused || this.holds > 0 || typing()) {
			if (signal.aborted) throw new Error("Cancelled.");
			if (this.controlAbort?.signal.aborted || this.isControlStopped(this.agent)) throw new Error(CONTROL_STOPPED_MESSAGE);
			if (Date.now() - started > MAX_PAUSE_MS) throw new Error("Computer use has been paused by the user for a long time. Stop here and ask the user whether to continue.");
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
		if (this.controlAbort?.signal.aborted || this.isControlStopped(this.agent)) throw new Error(CONTROL_STOPPED_MESSAGE);
		return true;
	}
	/** Why the agent cannot wait for the user on screen right now (undefined: it can). */
	handOffBlocker() {
		const s = this.settings();
		if (s.handOff === false) return "Waiting for the user on screen is turned off in settings (they may be away or using remote control): ask them in chat instead.";
		if (!this.visible || !(s.overlay || s.hostWindow === "pet")) return "The progress card is hidden, so the user cannot continue you from the screen: ask them in chat instead.";
	}
	/** Whether the user can see the card or border right now (so a hand-off can show and be continued). */
	canHandOff() {
		return this.handOffBlocker() === void 0;
	}
	/**
	* Ring candidates (physical px) and wait until the user clicks one, writes a
	* note instead, or dismisses it (index -1). Computer use stays paused meanwhile.
	*/
	async pick(rects, labels, text, signal) {
		const started = Date.now();
		this.lastPick = void 0;
		this.paused = true;
		try {
			await this.helper.call("pick_show", {
				rects: rects.map((r) => [
					r.x,
					r.y,
					r.width,
					r.height
				]),
				labels,
				text: text.slice(0, 60)
			});
			await this.yieldToUser(signal, false);
		} catch (error) {
			await this.helper.call("pick_clear", {}).catch(() => {});
			if (this.paused) {
				this.paused = false;
				await this.helper.call("overlay_pause", { paused: false }).catch(() => {});
			}
			throw error;
		}
		const answer = this.lastPick ?? {
			index: -1,
			label: "",
			note: ""
		};
		this.lastPick = void 0;
		return {
			...answer,
			ms: Date.now() - started
		};
	}
	/**
	* Hold the agent (as if paused) while `work` delivers the user's feedback, so
	* no action of the old plan runs before the agent has it. Bounded by HOLD_MAX_MS.
	*/
	holdWhile(work, note) {
		this.holds++;
		this.feedbackNote = note;
		let released = false;
		const release = () => {
			if (released) return;
			released = true;
			clearTimeout(timer);
			this.holds = Math.max(0, this.holds - 1);
		};
		const timer = setTimeout(release, HOLD_MAX_MS);
		timer.unref?.();
		let running;
		try {
			running = work();
		} catch (error) {
			running = Promise.reject(error);
		}
		Promise.resolve(running).catch((error) => this.log(`feedback: ${String(error)}`)).finally(release);
	}
	/** What the agent should know about feedback that arrived while it waited (read once). */
	takeFeedbackNote() {
		const note = this.feedbackNote;
		this.feedbackNote = "";
		return note;
	}
	/** Outline the user's no-go zones on screen and keep them for the action guard (until this turn ends). */
	async setNoGo(zones) {
		this.noGoZones = zones.map((z) => ({ ...z }));
		if (this.noGoZones.length === 0) await this.helper.call("nogo_clear", {}).catch(() => {});
		else await this.helper.call("nogo_show", { rects: this.noGoZones.map((z) => [
			z.x,
			z.y,
			z.width,
			z.height
		]) }).catch(() => {});
	}
	/**
	* Hand a step to the user: the card says what to do and computer use stays
	* paused until they press continue (or stop). Returns how long they took.
	*/
	async handOff(text, signal) {
		const started = Date.now();
		this.paused = true;
		await this.helper.call("overlay_handoff", { text: text.slice(0, 80) }).catch(() => {});
		try {
			await this.yieldToUser(signal, false);
		} catch (error) {
			if (this.paused) {
				this.paused = false;
				await this.helper.call("overlay_pause", { paused: false }).catch(() => {});
			}
			throw error;
		}
		return Date.now() - started;
	}
	/** Called before every action: shows the overlay once and updates its status line. */
	async begin(agent, status) {
		for (;;) {
			if (agent && this.stoppedAgents.has(agent)) throw new Error(CONTROL_STOPPED_MESSAGE);
			if (this.ending || this.starting || this.reattaching) {
				await (this.ending ?? this.starting ?? this.reattaching);
				continue;
			}
			if (this.layout && this.visible && this.agent !== agent) {
				await this.end(this.agent, true);
				continue;
			}
			break;
		}
		if (!this.visible || this.agent !== agent) this.runId++;
		const run = this.runId;
		if (this.workTab && this.workTab.agent !== agent) this.workTab = void 0;
		if (agent) this.agent = agent;
		this.cancelReplyHandoff();
		if (!this.controlAbort || this.controlAbort.signal.aborted) this.controlAbort = new AbortController();
		this.reply = "";
		this.armIdle();
		this.armUnused();
		const settings = this.settings();
		if (!this.visible) {
			this.visible = true;
			this.helperLost = false;
			this.paused = false;
			this.userActions = [];
			this.starting = this.start(agent, status, settings);
			try {
				await this.starting;
			} finally {
				this.starting = void 0;
			}
			return run;
		}
		if (this.helperLost) await this.reattachOverlay(status);
		const cycle = this.layout;
		if (cycle && settings.hostWindow !== "keep") {
			this.starting = this.updateLayout(cycle, settings);
			try {
				await this.starting;
			} finally {
				this.starting = void 0;
			}
		}
		this.helper.call("overlay_phase", { phase: "tool" }).catch(() => {});
		await this.status(status);
		return run;
	}
	/** A delayed browser operation may not register a work tab for another owner or run. */
	isCurrentRun(run, agent) {
		return this.visible && !this.paused && !this.stopping && this.runId === run && this.agent === agent;
	}
	async showOverlay(status, settings) {
		const pet = settings.hostWindow === "pet";
		if (!settings.overlay && !pet) return true;
		try {
			await this.helper.call("overlay_show", {
				label: pet ? `${settings.overlayLabel || "DeepSeek Harness"} 正在操控` : `${settings.overlayLabel || "DeepSeek Harness"} 正在操控你的电脑`,
				status,
				icon: this.iconPath,
				iconLight: this.iconPath.replace(/deepseek-white\.png$/, "deepseek-black.png"),
				idleMs: settings.userIdleMs,
				userPauses: settings.workMode !== "quiet" && settings.workMode !== "background",
				glow: settings.overlay,
				pet,
				petSize: settings.petSize,
				petOpacity: settings.cardOpacity,
				thinking: this.thinking
			});
			return true;
		} catch (error) {
			this.log(`overlay: ${String(error)}`);
			return false;
		}
	}
	reattachOverlay(status) {
		if (this.reattaching) return this.reattaching;
		const work = (async () => {
			if (!this.visible || this.stopping || !this.helperLost) return;
			const settings = this.settings();
			if (!await this.showOverlay(status ?? this.steps.at(-1) ?? "", settings)) return;
			this.helperLost = false;
			if (!this.visible || this.stopping) {
				await this.helper.call("overlay_hide").catch(() => {});
				return;
			}
			if (this.noGoZones.length > 0) await this.helper.call("nogo_show", { rects: this.noGoZones.map((z) => [
				z.x,
				z.y,
				z.width,
				z.height
			]) }).catch(() => {});
			if (this.paused) await this.helper.call("overlay_pause", { paused: true }).catch(() => {});
			if (settings.hostWindow === "pet" && (this.steps.length > 0 || this.thinking || this.reply)) await this.helper.call("pet_update", {
				thinking: this.thinking.trim(),
				...this.reply.trim() ? { reply: this.reply.trim() } : {},
				steps: this.steps,
				total: this.stepTotal
			}).catch(() => {});
		})();
		this.reattaching = work;
		work.finally(() => {
			if (this.reattaching === work) this.reattaching = void 0;
		});
		return work;
	}
	async start(agent, status, settings) {
		await this.rememberHost(settings.harnessUrl).catch((error) => this.log(`remember host: ${String(error)}`));
		await this.onStart?.().catch((error) => this.log(`overlay start: ${String(error)}`));
		if (!this.visible || this.stopping) return;
		if (settings.hostWindow !== "keep") {
			this.layout = {
				id: randomUUID(),
				receipts: [],
				cardAttempted: false
			};
			const cycle = this.layout;
			try {
				await this.helper.call("window_recover");
				if (this.layout === cycle) await this.shrinkHost(cycle, settings.hostWindow);
			} catch (error) {
				this.log(`recover host layout: ${String(error)}`);
			}
		}
		if (!this.visible || this.stopping) return;
		const pet = settings.hostWindow === "pet";
		if (settings.overlay || pet) {
			if (this.streamAgent !== agent) this.thinking = "";
			this.steps = status ? [status] : [];
			this.stepTotal = this.steps.length;
			await this.showOverlay(status, settings);
		}
	}
	async status(status) {
		const settings = this.settings();
		if (!this.visible) return;
		this.armUnused();
		if (settings.hostWindow === "pet") {
			this.step(status);
			return;
		}
		if (settings.overlay) await this.helper.call("overlay_status", { status }).catch(() => {});
	}
	/** One more step on the card's timeline. */
	step(text) {
		const line = plainLine(text).trim();
		if (line === "" || this.steps.at(-1) === line) return;
		this.steps = [...this.steps, line].slice(-8);
		this.stepTotal++;
		this.schedulePush();
	}
	/** Live model output (DSH agent/assistant-stream) for the progress card. */
	stream(agent, frame) {
		if (this.visible && agent !== this.agent) return;
		if (agent !== this.streamAgent) {
			this.streamAgent = agent;
			this.thinking = "";
			this.reply = "";
			this.steps = [];
		}
		if (frame.type === "start") {
			this.cancelReplyHandoff();
			this.thinking = "";
			this.reply = "";
			if (this.visible && agent === this.agent) this.helper.call("overlay_phase", { phase: "llm" }).catch(() => {});
			this.schedulePush();
			return;
		}
		if (this.visible && agent === this.agent) this.armIdle();
		const chunk = frame.type === "chunk" ? frame.chunk : void 0;
		if (!chunk) return;
		if (chunk.type === "text-delta" && chunk.text) {
			if (this.visible && this.agent && agent === this.agent && !this.paused && !this.stopping) {
				this.helper.call("overlay_phase", { phase: "" }).catch(() => {});
				if (this.settings().hostWindow === "pet") {
					this.reply = plainLine(this.reply + chunk.text).slice(-300);
					this.schedulePush();
				}
				this.replyChars += chunk.text.length;
				if (this.replyChars >= 260) this.handOffReply();
				else if (!this.replyTimer && chunk.text.trim()) {
					this.replyTimer = setTimeout(() => {
						this.replyTimer = void 0;
						if (this.replyChars >= 40) this.handOffReply();
						else this.replyChars = 0;
					}, REPLY_HANDOFF_MS);
					this.replyTimer.unref?.();
				}
			}
			return;
		}
		this.cancelReplyHandoff();
		if (chunk.type !== "reasoning-delta" || !chunk.text) return;
		if (this.thinking === "" && this.visible && agent === this.agent) this.helper.call("overlay_phase", { phase: "" }).catch(() => {});
		this.reply = "";
		this.thinking = plainLine(this.thinking + chunk.text).slice(-300);
		this.schedulePush();
	}
	replyChars = 0;
	cancelReplyHandoff() {
		if (this.replyTimer) clearTimeout(this.replyTimer);
		this.replyTimer = void 0;
		this.replyChars = 0;
	}
	handOffReply() {
		this.cancelReplyHandoff();
		const agent = this.agent;
		if (!agent || !this.visible || this.paused || this.stopping) return;
		this.end(agent, true).catch((error) => this.log(`reply handoff: ${String(error)}`));
	}
	/** A tool of another plugin started (computer-use tools report their own steps). */
	toolStarted(agent, name, detail) {
		if (agent === this.agent) this.cancelReplyHandoff();
		if (agent !== this.streamAgent) return;
		if (this.visible && agent === this.agent) {
			this.armIdle();
			if (++this.otherTools >= UNUSED_AFTER_TOOLS && !this.paused) {
				this.log("computer use not used for a while (other tools running): overlay released");
				this.end();
				return;
			}
		}
		this.step(`${TOOL_NAMES[name] ?? name}${detail ? `：${detail}` : ""}`);
	}
	schedulePush() {
		if (!this.visible || this.settings().hostWindow !== "pet" || this.agent !== this.streamAgent || this.pushTimer) return;
		this.pushTimer = setTimeout(() => {
			this.pushTimer = void 0;
			if (!this.visible) return;
			this.helper.call("pet_update", {
				thinking: this.thinking.trim(),
				...this.reply.trim() ? { reply: this.reply.trim() } : {},
				steps: this.steps,
				total: this.stepTotal
			}).catch(() => {});
		}, 80);
		this.pushTimer.unref?.();
	}
	/** Agent finished (idle), was cancelled, or the plugin is stopping. */
	async end(agent, replying = false) {
		if (agent !== void 0 && this.agent !== void 0 && agent !== this.agent) return;
		if (this.idleTimer) clearTimeout(this.idleTimer);
		this.idleTimer = void 0;
		if (this.unusedTimer) clearTimeout(this.unusedTimer);
		this.unusedTimer = void 0;
		this.otherTools = 0;
		this.cancelReplyHandoff();
		this.agent = void 0;
		this.paused = false;
		this.helperLost = false;
		this.demoActions = void 0;
		this.holds = 0;
		this.feedbackNote = "";
		if (this.noGoZones.length > 0) {
			this.noGoZones = [];
			this.helper.call("nogo_clear", {}).catch(() => {});
		}
		if (this.waitSkippers.size > 0) {
			this.waitSkippers.clear();
			this.helper.call("overlay_waiting", { waiting: false }).catch(() => {});
		}
		if (!replying && (agent === void 0 || this.workTab?.agent === agent)) this.workTab = void 0;
		if (!this.visible) return this.ending;
		this.visible = false;
		const cycle = this.layout;
		this.layout = void 0;
		if (this.pushTimer) {
			clearTimeout(this.pushTimer);
			this.pushTimer = void 0;
		}
		this.ending = (async () => {
			if (this.reattaching) await this.reattaching;
			if (this.starting) await this.starting;
			this.boundHost = void 0;
			await this.onRelease?.().catch((error) => this.log(`release input: ${String(error)}`));
			if (!replying && this.settings().hostWindow === "pet" && !this.stopping) await this.helper.call("pet_finish", { holdMs: FINISH_HOLD_MS }).catch(() => {});
			else await this.helper.call("overlay_hide").catch(() => {});
			if (cycle) await this.restoreHost(cycle);
		})();
		try {
			await this.ending;
		} finally {
			this.ending = void 0;
		}
	}
	isRememberedWebWindow(win) {
		return this.webHosts.get(win.hwnd)?.pid === win.pid;
	}
	forgetWorkTab(agent) {
		if (this.agent === agent) this.runId++;
		if (this.workTab?.agent === agent) this.workTab = void 0;
	}
	rememberWorkTab(agent, win, tab) {
		if (agent && agent === this.agent && this.boundHost?.hwnd === win.hwnd && this.boundHost.pid === win.pid && this.isRememberedWebWindow(win)) this.workTab = {
			agent,
			hwnd: win.hwnd,
			pid: win.pid,
			tab
		};
	}
	rememberWebHost(win, tab) {
		let known = this.webHosts.get(win.hwnd);
		if (!known || known.pid !== win.pid) {
			known = {
				pid: win.pid,
				hostTabs: /* @__PURE__ */ new Set()
			};
			this.webHosts.set(win.hwnd, known);
		}
		if (tab) known.hostTabs.add(tab);
		this.boundHost ??= win;
		return this.boundHost.hwnd === win.hwnd && this.boundHost.pid === win.pid;
	}
	isWorkTab(agent, win, tab) {
		const work = this.workTab, known = this.webHosts.get(win.hwnd);
		return !!work && work.agent === agent && agent === this.agent && work.hwnd === win.hwnd && work.pid === win.pid && this.boundHost?.hwnd === win.hwnd && this.boundHost.pid === win.pid && work.tab === tab && known?.pid === win.pid && !known.hostTabs.has(tab);
	}
	async rememberHost(harnessUrl) {
		const foreground = await this.helper.call("foreground");
		if (foreground?.hwnd && isHostWindow(foreground)) {
			this.boundHost = foreground;
			return;
		}
		if (foreground?.hwnd && harnessUrl && isBrowser(foreground)) {
			const state = await readBrowserTab(this.helper, foreground);
			if (isHarnessAddress(state?.url, harnessUrl)) {
				this.rememberWebHost(foreground, state?.tab);
				return;
			}
			if (this.isRememberedWebWindow(foreground)) {
				this.boundHost = foreground;
				return;
			}
		}
		const desktop = (await this.helper.call("windows")).filter((win) => isHostWindow(win) && !win.minimized).sort((a, b) => b.width * b.height - a.width * a.height)[0];
		if (desktop) this.boundHost = desktop;
	}
	/**
	* Stop computer control without changing foreground focus or
	* cancelling the whole conversation turn. Any in-flight wait exits at once
	* and subsequent desktop tool calls in this turn are refused cleanly until
	* the agent finishes its turn (goes idle).
	*/
	stopControl(reason) {
		if (this.stopping) return;
		this.stopping = true;
		const agent = this.agent;
		if (agent) this.stoppedAgents.add(agent);
		this.log(`computer use control stopped by the user (${reason}); returning to DeepSeek Harness`);
		this.waitSkippers.clear();
		try {
			this.controlAbort?.abort("control_stopped");
		} catch {}
		this.end().finally(() => {
			this.stopping = false;
		});
	}
	/** Counted from the last computer action only: model output and other tools do not keep the overlay up. */
	armUnused() {
		this.otherTools = 0;
		if (this.unusedTimer) clearTimeout(this.unusedTimer);
		this.unusedTimer = setTimeout(() => {
			if (this.paused) {
				this.armUnused();
				return;
			}
			this.log("computer use not used for a while: overlay released");
			this.end();
		}, UNUSED_HIDE_MS);
		this.unusedTimer.unref();
	}
	armIdle() {
		if (this.idleTimer) clearTimeout(this.idleTimer);
		this.idleTimer = setTimeout(() => {
			this.end();
		}, IDLE_HIDE_MS);
		this.idleTimer.unref();
	}
	async updateLayout(cycle, settings) {
		if (settings.hostWindow === "pet" && !cycle.cardAttempted) await this.shrinkHost(cycle, "card", true);
		const card = cycle.receipts.find((win) => win.mode === "card");
		if (card && this.layout === cycle && settings.cardOpacity !== this.cardOpacity) {
			this.cardOpacity = settings.cardOpacity;
			await this.helper.call("card_opacity", {
				...card,
				opacity: this.cardOpacity
			}).catch((error) => this.log(`card opacity: ${String(error)}`));
		}
	}
	async shrinkHost(cycle, mode, reopened = false) {
		try {
			let rows = (await this.helper.call("windows")).filter((row) => isHostWindow(row) && !row.minimized && Number.isSafeInteger(row.hwnd) && row.hwnd > 0 && Number.isSafeInteger(row.pid) && row.pid > 0);
			if (reopened) rows = rows.filter((row) => cycle.receipts.some((r) => r.hwnd === row.hwnd && r.pid === row.pid && r.mode === "minimize"));
			if (!rows.length || this.layout !== cycle || this.paused || this.stopping) return;
			if (mode !== "card") {
				for (const row of rows) {
					if (this.layout !== cycle || this.paused || this.stopping) break;
					await this.changeLayout(cycle, row, "minimize", {});
				}
				return;
			}
			const main = rows.find((row) => row.foreground) ?? rows.reduce((a, b) => a.width * a.height >= b.width * b.height ? a : b);
			const displays = await this.helper.call("displays");
			const cx = main.x + main.width / 2, cy = main.y + main.height / 2;
			const display = displays.find((d) => cx >= d.x && cx < d.x + d.width && cy >= d.y && cy < d.y + d.height) ?? displays.find((d) => d.primary) ?? displays[0];
			if (!display || this.layout !== cycle || this.paused || this.stopping) return;
			cycle.cardAttempted = true;
			this.cardOpacity = this.settings().cardOpacity;
			await this.changeLayout(cycle, main, "card", {
				reopened,
				opacity: this.cardOpacity,
				...cardRect(display)
			});
		} catch (error) {
			this.log(`host window ${mode}: ${String(error)}`);
		}
	}
	async changeLayout(cycle, { hwnd, pid }, mode, placement) {
		const expected = {
			hwnd,
			pid,
			cycle: cycle.id,
			mode
		};
		const ack = mode === "card" ? await this.helper.call("window_card", {
			...expected,
			...placement
		}) : await this.helper.call("window_cmd", {
			...expected,
			op: "minimize"
		});
		if (ack?.hwnd !== hwnd || ack.pid !== pid || ack.cycle !== cycle.id || ack.mode !== mode) throw new Error(`no confirmed ${mode} for HWND ${hwnd}, PID ${pid}`);
		cycle.receipts = cycle.receipts.filter((r) => r.hwnd !== hwnd || r.pid !== pid);
		cycle.receipts.push(expected);
	}
	async restoreHost(cycle) {
		for (const receipt of cycle.receipts) try {
			if (await this.helper.call("window_uncard", { ...receipt }) !== true) throw new Error("restoration not confirmed");
		} catch (error) {
			this.log(`restore ${receipt.mode} HWND ${receipt.hwnd}, PID ${receipt.pid}: ${String(error)}`);
		}
	}
};
//#endregion
//#region lib/types/computer.js
/**
* The computer-use engine behind the tools: one coordinate space (the latest
* screenshot of the current display), access checks against the window that
* will receive the input, overlay status, and post-action screenshots.
*/
/** Visible typing pace (ms per character). */
const CHAR_DELAY_MS = 12;
/** Text longer than this is pasted (stream / paste modes). */
const PASTE_OVER = 200;
const ACTIONS = [
	"screenshot",
	"left_click",
	"right_click",
	"middle_click",
	"double_click",
	"triple_click",
	"mouse_move",
	"left_click_drag",
	"left_mouse_down",
	"left_mouse_up",
	"scroll",
	"type",
	"key",
	"hold_key",
	"wait",
	"zoom",
	"cursor_position",
	"ui_action"
];
/** Controls whose labels indicate non-idempotent/destructive actions: never auto-retry via physical click after UIA invoke. */
const NON_IDEMPOTENT_CONTROL = /\b(submit|delete|remove|pay|checkout|purchase|send|confirm|transfer|order)\b|提交|删除|移除|支付|付款|下单|转账|确认删除|清空|发送/i;
/** Actions that change something on screen and deserve a fresh screenshot. */
const MUTATING = /* @__PURE__ */ new Set([
	"left_click",
	"right_click",
	"middle_click",
	"double_click",
	"triple_click",
	"left_click_drag",
	"left_mouse_down",
	"left_mouse_up",
	"scroll",
	"type",
	"key",
	"hold_key",
	"mouse_move",
	"ui_action"
]);
/** Whitespace-insensitive tail of typed text, as it should appear in the field afterwards. */
function typedTextLanded(typed, fieldValue) {
	const norm = (v) => v.replace(/\s+/g, "");
	const want = norm(typed);
	if (want === "") return true;
	const tail = want.length > 24 ? want.slice(-24) : want;
	return norm(fieldValue).includes(tail);
}
/** Exact label bounds, including labels Windows OCR split into several words. */
function ocrLabelBoxes(lines, label) {
	const compact = (text) => text.replace(/\s+/g, "").toLowerCase();
	const stripEdgeMarks = (text) => text.replace(/^[\s:：,，.。;；!?！？↑↓▲▼▾▴()（）[\]【】]+|[\s:：,，.。;；!?！？↑↓▲▼▾▴()（）[\]【】]+$/g, "");
	const wanted = compact(label);
	const boxes = [];
	if (!wanted) return boxes;
	for (const line of lines) {
		if (compact(line.text) === wanted || stripEdgeMarks(compact(line.text)) === wanted) {
			boxes.push({
				...line,
				text: label,
				lineText: line.text
			});
			continue;
		}
		const words = line.words ?? [];
		for (let start = 0; start < words.length; start++) {
			let joined = "";
			let matched = false;
			for (let end = start; end < words.length; end++) {
				joined += compact(words[end].text);
				if (!wanted.startsWith(joined)) break;
				if (joined !== wanted) continue;
				const span = words.slice(start, end + 1);
				const x = Math.min(...span.map((w) => w.x));
				const y = Math.min(...span.map((w) => w.y));
				boxes.push({
					text: label,
					lineText: line.text,
					x,
					y,
					width: Math.max(...span.map((w) => w.x + w.width)) - x,
					height: Math.max(...span.map((w) => w.y + w.height)) - y
				});
				matched = true;
				break;
			}
			if (!matched) {
				const w = words[start];
				if (stripEdgeMarks(compact(w.text)) === wanted) boxes.push({
					text: label,
					lineText: line.text,
					x: w.x,
					y: w.y,
					width: w.width,
					height: w.height
				});
			}
		}
	}
	return boxes;
}
/** Actions that wait for the user to stop typing before they run. */
const INPUT = new Set([...MUTATING].filter((action) => action !== "mouse_move"));
/** Actions whose input goes to the foreground window. */
const KEYBOARD = /* @__PURE__ */ new Set([
	"type",
	"key",
	"hold_key"
]);
/** Actions that only look: they don't end a run of waits (the pill keeps counting). */
const LOOK_ONLY = /* @__PURE__ */ new Set([
	"wait",
	"screenshot",
	"zoom",
	"cursor_position"
]);
/** Below this fraction of changed sample pixels, the screen counts as unchanged. */
const UNCHANGED_DIFF = 5e-4;
/** Text returned instead of an identical screenshot. */
const UNCHANGED_TEXT = "Compared with the previous screenshot, the action had no visible effect. If a click missed, locate the intended control by name or marks. For visible text use ui_elements({ocr:true, query:\"label\"}) to get its exact position and surrounding text before retrying.";
/** How long a named control may take to appear before the action gives up. */
const TARGET_WAIT_MS = 3e3;
/** A click (glide, press, feedback) takes well under a second; longer means something is stuck. */
const CLICK_TIMEOUT_MS = 8e3;
/** Pause between looks while waiting for a control or a window. */
const POLL_MS = 200;
/** wait until: give up early once the screen and window text have been still this long. */
const WAIT_STILL_MS = 6e3;
const WAIT_STILL_WINDOW_MS = 15e3;
/** Same-spot click warning window (2 minutes) and radius (±24 physical pixels). */
const REPEAT_WINDOW_MS = 12e4;
const REPEAT_RADIUS_PX = 24;
/** Near-miss snapping: how far (screenshot pixels) a click may land off a small control and still go to it. */
const SNAP_MODEL_PX = 8;
/** Only controls up to this many snap radii across (about 64 screenshot pixels) are small enough to snap to. */
const SNAP_MAX_SIZE = 8;
/** What a near-miss may land on: bare page or window background, never text or a field. */
const SNAP_FROM = /* @__PURE__ */ new Set([
	"Pane",
	"Group",
	"Document",
	"Custom"
]);
function displayKey(display) {
	return `${display.x},${display.y},${display.width},${display.height}`;
}
var Computer = class Computer {
	helper;
	access;
	overlay;
	settings;
	elevated;
	backendStats;
	displays = [];
	displayIndex = -1;
	heldButton = false;
	/** Dimensions of the latest full-display screenshot shown to the model (keeps coordinate conversion exact across detail modes). */
	lastShot;
	/** Recent click locations (repeat counter + scoped auto physical-click fallback if a UIA invoke had no effect). */
	clickHistory = [];
	/** Per-session turn counter so helper-side click repeat history resets cleanly across sessions and turns. */
	turnEpochs = /* @__PURE__ */ new Map();
	/** Rolling per-phase timing samples (settle + screenshot) for diagnostics & performance profiling. */
	phaseSamples = [];
	/** The agent that last wrote the clipboard; when it goes idle the user's clipboard comes back. */
	clipboardAgent;
	/** Single-machine desktop control lease preventing concurrent sessions from colliding. */
	lease;
	/** Per-window UI Automation tree snapshot tracker for incremental `diff: true` queries. */
	uiDiff = new UiDiffTracker();
	constructor(helper, access, overlay, settings, lease = new DesktopLease(), elevated, backendStats = new BackendStatsStore()) {
		this.helper = helper;
		this.access = access;
		this.overlay = overlay;
		this.settings = settings;
		this.elevated = elevated;
		this.backendStats = backendStats;
		this.lease = lease;
		overlay.onStart = () => this.noteStart();
	}
	/** Helper to use for a window: automatically elevates via UAC on demand when the target is an admin (UIPI) window. */
	async helperFor(call, win, verb, requireForElevated = true) {
		if (!win?.elevated) return this.helper;
		if (!this.elevated) {
			if (requireForElevated) this.assertNotElevated(win, verb);
			return this.helper;
		}
		await this.overlay.status(`请求管理员权限以操控 ${win.exe || "窗口"}…`).catch(() => {});
		return this.elevated.ensure(call.session, `${win.exe || "this window"} ("${win.title.slice(0, 60)}")`, verb);
	}
	async refreshDisplays() {
		const rows = await this.helper.call("displays");
		if (rows.length === 0) throw new Error("No display found.");
		this.displays = rows;
		if (this.displayIndex < 0 || this.displayIndex >= rows.length) this.displayIndex = Math.max(0, rows.findIndex((row) => row.primary));
		return rows;
	}
	async display() {
		if (this.displays.length === 0) await this.refreshDisplays();
		return this.displays[this.displayIndex] ?? this.displays[0];
	}
	async selectDisplay(index) {
		const rows = await this.refreshDisplays();
		if (!Number.isInteger(index) || index < 0 || index >= rows.length) throw new Error(`Display ${index} does not exist; there are ${rows.length} (0-${rows.length - 1}).`);
		this.displayIndex = index;
		this.lastShot = void 0;
		return rows[index];
	}
	get currentIndex() {
		return Math.max(0, this.displayIndex);
	}
	shotBudget(detail = "high") {
		const s = this.settings();
		const base = {
			maxLongEdge: s.maxLongEdge,
			maxPixels: s.maxPixels,
			jpegQuality: s.jpegQuality
		};
		return detail === "low" ? compactLimits(base) : base;
	}
	shotSize(display, detail = "high") {
		return screenshotSize(display, this.shotBudget(detail));
	}
	/** Coordinate space of the latest full screenshot of `display` (or its default full size before any capture). */
	coordSize(display) {
		return this.lastShot?.displayKey === displayKey(display) ? this.lastShot.size : this.shotSize(display);
	}
	async point(coordinate, field = "coordinate") {
		if (!Array.isArray(coordinate) || coordinate.length !== 2) throw new Error(`${field} must be [x, y] in screenshot pixels.`);
		const display = await this.display();
		return toPhysical({
			x: coordinate[0],
			y: coordinate[1]
		}, display, this.coordSize(display));
	}
	async toModel(point) {
		const display = await this.display();
		return {
			...toScreenshot(point, display, this.coordSize(display)),
			offscreen: !contains$1(display, point)
		};
	}
	/** Unconditional full screenshot (used when the model must see a fresh frame, e.g. after pause/switch). */
	async screenshot(detail = "high") {
		await this.refreshDisplays();
		const display = await this.display();
		const budget = this.shotBudget(detail);
		const size = screenshotSize(display, budget);
		const shot = await this.capture(display, size, {
			mark: true,
			slot: "full",
			quality: budget.jpegQuality
		});
		this.lastShot = {
			displayKey: displayKey(display),
			size: {
				width: shot.width,
				height: shot.height
			}
		};
		await this.remember();
		return shot;
	}
	/**
	* Explicit model-requested screenshot: deduplicates against the last full
	* screenshot shown to the model unless `force: true` or higher detail is asked.
	*/
	async takeScreenshot(options = {}) {
		const detail = options.detail ?? "high";
		if (options.force) return this.screenshot(detail);
		await this.refreshDisplays();
		const display = await this.display();
		const budget = this.shotBudget(detail);
		const size = screenshotSize(display, budget);
		const shot = await this.capture(display, size, {
			compare: true,
			threshold: UNCHANGED_DIFF,
			slot: "full",
			quality: budget.jpegQuality
		});
		if (shot) this.lastShot = {
			displayKey: displayKey(display),
			size: {
				width: shot.width,
				height: shot.height
			}
		};
		await this.remember();
		return shot ?? "unchanged";
	}
	/**
	* A fresh post-action screenshot, or 'unchanged' when the screen looks the
	* same as in the last one the model saw (saves an image and tells it the
	* action had no visible effect). Respects `autoScreenshotDetail` unless
	* overridden by an explicit `detail`.
	*/
	async freshShot(detail) {
		await this.refreshDisplays();
		const display = await this.display();
		const effective = detail ?? (this.settings().autoScreenshotDetail === "compact" ? "low" : "high");
		const budget = this.shotBudget(effective);
		const size = screenshotSize(display, budget);
		const shot = await this.capture(display, size, {
			compare: true,
			threshold: UNCHANGED_DIFF,
			slot: "full",
			quality: budget.jpegQuality
		});
		if (shot) this.lastShot = {
			displayKey: displayKey(display),
			size: {
				width: shot.width,
				height: shot.height
			}
		};
		await this.remember();
		return shot ?? "unchanged";
	}
	/** The foreground window as of the model's latest look at the screen. */
	seen;
	/** The last wait found the work window closed or behind the user's: the next blind input is held once. */
	leftBehind;
	/** Snapshot of the foreground window geometry captured during the latest screenshot/marks look. */
	lastShotWindow;
	/** Most recent Set-of-Marks element list so `target: "#12"` resolves directly until the screen mutates. */
	lastMarks;
	/** The latest foreground window that was not DeepSeek Harness itself. */
	lastTarget;
	/** A new turn starts: the user may have rearranged things while chatting. */
	resetLook() {
		this.seen = void 0;
		this.lastShotWindow = void 0;
		this.lastMarks = void 0;
	}
	/** Drop cached Set-of-Marks indices whenever the screen or foreground state mutates. */
	invalidateMarks() {
		this.lastMarks = void 0;
	}
	async remember() {
		const now = (this.isQuiet() ? await this.workWindow() : void 0) ?? await this.foreground().catch(() => void 0);
		if (!now || !isTransientShell(now)) {
			this.seen = now;
			this.lastShotWindow = now && !isHostWindow(now) && now.width > 0 && now.height > 0 ? {
				hwnd: now.hwnd,
				pid: now.pid,
				exe: now.exe,
				title: now.title,
				x: now.x,
				y: now.y,
				width: now.width,
				height: now.height
			} : void 0;
		}
	}
	/**
	* Did another window come to the front since the model last looked, without
	* the agent acting in between? Then the user (or a popup) changed the screen.
	*/
	async foregroundChanged() {
		const seen = this.seen;
		if (!seen) return void 0;
		const now = await this.foreground().catch(() => void 0);
		return now && now.hwnd !== seen.hwnd && now.pid !== seen.pid ? now : void 0;
	}
	async capture(rect, out, options = {}) {
		const { quality, ...rest } = options;
		const print = await this.coveredWork();
		const result = await this.helper.call("screenshot", {
			x: rect.x,
			y: rect.y,
			width: rect.width,
			height: rect.height,
			outWidth: out.width,
			outHeight: out.height,
			quality: quality ?? this.settings().jpegQuality,
			...rest,
			...print ? { printHwnd: print.hwnd } : {}
		}, 3e4);
		if (result.unchanged || result.data === void 0) return void 0;
		return {
			data: Buffer.from(result.data, "base64"),
			width: result.width,
			height: result.height
		};
	}
	/** In quiet / background modes, the work window when it is not in front: screenshots draw it over what covers it. */
	async coveredWork() {
		if (!this.isQuiet()) return void 0;
		const work = await this.workWindow();
		if (!work) return void 0;
		if (work.minimized) await this.unminimizeQuietly(work);
		return (await this.foreground().catch(() => void 0))?.hwnd === work.hwnd ? void 0 : work;
	}
	async zoom(region, options = {}) {
		if (!Array.isArray(region)) throw new Error("zoom needs region: [x1, y1, x2, y2] in screenshot pixels.");
		const display = await this.display();
		const space = this.coordSize(display);
		const rect = regionToPhysical(region, display, space);
		const budget = this.shotBudget(options.detail ?? "high");
		const out = screenshotSize(rect, budget);
		const tl = toScreenshot({
			x: rect.x,
			y: rect.y
		}, display, space);
		const br = toScreenshot({
			x: rect.x + rect.width,
			y: rect.y + rect.height
		}, display, space);
		const ruler = br.x > tl.x && br.y > tl.y ? [
			tl.x,
			tl.y,
			br.x,
			br.y
		] : void 0;
		const shot = await this.capture(rect, out, {
			mark: true,
			...options.force ? {} : {
				compare: true,
				threshold: UNCHANGED_DIFF
			},
			slot: "zoom",
			quality: budget.jpegQuality,
			...ruler ? { ruler } : {}
		});
		await this.remember();
		return shot ?? "unchanged";
	}
	/** Record a click position and return how many times this spot (±24 px) was clicked in the same session & window in the last 2 minutes. */
	noteClick(point, helperRepeat, via = "physical", meta) {
		const now = Date.now();
		while (this.clickHistory.length > 0 && now - this.clickHistory[0].at > REPEAT_WINDOW_MS) this.clickHistory.shift();
		let local = 0;
		if (point) {
			this.clickHistory.push({
				x: point.x,
				y: point.y,
				at: now,
				via,
				...meta?.session ? { session: meta.session } : {},
				...meta?.hwnd !== void 0 ? { hwnd: meta.hwnd } : {},
				...meta?.name ? { name: meta.name } : {}
			});
			for (const entry of this.clickHistory) {
				if (meta?.session && entry.session && entry.session !== meta.session) continue;
				if (meta?.hwnd !== void 0 && entry.hwnd !== void 0 && entry.hwnd !== meta.hwnd) continue;
				if (Math.abs(entry.x - point.x) <= REPEAT_RADIUS_PX && Math.abs(entry.y - point.y) <= REPEAT_RADIUS_PX) local++;
			}
		}
		return typeof helperRepeat === "number" && Number.isFinite(helperRepeat) && helperRepeat > 0 ? helperRepeat : local;
	}
	/**
	* Whether this spot (±24 px) in the same session & window was recently invoked via UIA
	* (and is NOT a non-idempotent submit/delete/pay button), so a retry upgrades to physical click.
	*/
	hadRecentUiaClickAt(point, session, hwnd, windowMs = 3e4) {
		if (!point) return false;
		const now = Date.now();
		for (let i = this.clickHistory.length - 1; i >= 0; i--) {
			const entry = this.clickHistory[i];
			if (now - entry.at > windowMs) break;
			if (session && entry.session && entry.session !== session) continue;
			if (hwnd !== void 0 && entry.hwnd !== void 0 && entry.hwnd !== hwnd) continue;
			if (Math.abs(entry.x - point.x) <= REPEAT_RADIUS_PX && Math.abs(entry.y - point.y) <= REPEAT_RADIUS_PX) {
				if (entry.via !== "uia") return false;
				if (entry.name && NON_IDEMPOTENT_CONTROL.test(entry.name)) return false;
				return true;
			}
		}
		return false;
	}
	/** Rolling average settle/screenshot phase timings for diagnostics. */
	timingSummary() {
		const n = this.phaseSamples.length;
		if (n === 0) return {
			samples: 0,
			avgSettleMs: 0,
			avgShotMs: 0
		};
		let settleSum = 0;
		let shotSum = 0;
		for (const s of this.phaseSamples) {
			settleSum += s.settleMs;
			shotSum += s.shotMs;
		}
		return {
			samples: n,
			avgSettleMs: Math.round(settleSum / n),
			avgShotMs: Math.round(shotSum / n)
		};
	}
	/** The window the agent works in while it stays out of the user's way (quiet / background modes). */
	work;
	/** The text field a background click picked: where the next `type` without a target goes. */
	field;
	/** Sessions whose current turn the user let use the foreground (background mode escalated to collaboration). */
	foregroundGrants = /* @__PURE__ */ new Set();
	/** The work mode for this session's turn. */
	mode(session) {
		const mode = this.settings().workMode ?? "efficient";
		return session !== void 0 && this.foregroundGrants.has(session) && mode === "background" ? "collab" : mode;
	}
	/** Quiet and background modes keep away from the user's foreground, mouse and keyboard. */
	isQuiet(session) {
		const mode = this.mode(session);
		return mode === "quiet" || mode === "background";
	}
	/** The user approved foreground control for the rest of this session's turn. */
	grantForeground(session) {
		this.foregroundGrants.add(session);
	}
	/** The session's turn ended: a foreground grant and per-turn click repeat history last one turn. */
	endTurn(session) {
		this.foregroundGrants.delete(session);
		this.turnEpochs.set(session, (this.turnEpochs.get(session) ?? 0) + 1);
		for (let i = this.clickHistory.length - 1; i >= 0; i--) if (this.clickHistory[i].session === session) this.clickHistory.splice(i, 1);
	}
	/** Make `win` the window the agent works in without bringing it forward. */
	setWork(win) {
		if (win && (isHostWindow(win) || isTransientShell(win))) return;
		if (win?.hwnd !== this.work?.hwnd) this.field = void 0;
		this.work = win;
	}
	/** The work window with its current geometry, if it still exists. */
	async workWindow() {
		const work = this.work;
		if (!work) return void 0;
		const rows = await this.windows().catch(() => []);
		const now = Array.isArray(rows) ? rows.find((win) => win.hwnd === work.hwnd) : void 0;
		if (!now) {
			this.work = void 0;
			this.field = void 0;
			return;
		}
		this.work = now;
		return now;
	}
	/**
	* Where named targets are looked up: the work window in quiet / background
	* modes (it may be behind the user's windows), else the foreground window.
	*/
	async targetWindow(session) {
		if (this.isQuiet(session)) {
			const work = await this.workWindow();
			if (work) return work;
		}
		return this.foreground();
	}
	/** A minimized work window is shown again behind the user's windows (it cannot be drawn or acted on minimized). */
	async unminimizeQuietly(win) {
		if (!win.minimized) return;
		await this.helper.call("restore_quiet", { hwnd: win.hwnd }, 3e3).catch(() => void 0);
	}
	async foreground() {
		const win = await this.helper.call("foreground");
		if (!win || typeof win.hwnd !== "number") return void 0;
		if (!isHostWindow(win) && !isTransientShell(win)) this.lastTarget = win;
		return win;
	}
	/**
	* The user clicked into the DeepSeek Harness card (to read or scroll the
	* chat): keys would go there. Put the window the agent was working in back
	* in front instead of refusing.
	*/
	async refocusFromHost() {
		const target = this.lastTarget;
		const fg = await this.foreground().catch(() => void 0);
		if (!fg || !(isHostWindow(fg) || isTransientShell(fg)) || !target || target.hwnd === fg.hwnd) return;
		if ((await this.focus(target).catch(() => void 0))?.focused) await setTimeout$1(80);
	}
	/** Prefer sampling the visible foreground target window (clamped to current display) so taskbar/side-app animations never disrupt settle detection. */
	async settleRect() {
		const display = await this.display();
		const fg = await this.foreground().catch(() => void 0);
		if (fg && !isHostWindow(fg) && !isTransientShell(fg) && !fg.minimized && fg.width >= 120 && fg.height >= 80) {
			const x1 = Math.max(display.x, fg.x);
			const y1 = Math.max(display.y, fg.y);
			const x2 = Math.min(display.x + display.width, fg.x + fg.width);
			const y2 = Math.min(display.y + display.height, fg.y + fg.height);
			if (x2 - x1 >= 120 && y2 - y1 >= 80) return {
				x: x1,
				y: y1,
				width: x2 - x1,
				height: y2 - y1
			};
		}
		return {
			x: display.x,
			y: display.y,
			width: display.width,
			height: display.height
		};
	}
	/** Wait at most `maxMs`, returning once the screen settles (for waits ≥ 4s, waits for a real visual update first and emits progress checkpoints if still changing so AI can act early or wait again). */
	async waitForQuiet(maxMs, signal, wait) {
		const started = Date.now();
		const waitSignal = wait?.signal ?? signal;
		const checkAfter = () => {
			if (wait?.controlStopped()) throw new Error(CONTROL_STOPPED_MESSAGE);
			if (signal.aborted) throw new Error("Cancelled.");
			if (wait?.skipped()) return {
				ms: Date.now() - started,
				skipped: true
			};
		};
		if (maxMs <= 600) {
			try {
				await setTimeout$1(maxMs, void 0, { signal: waitSignal });
			} catch (err) {
				const early = checkAfter();
				if (early) return early;
				throw err;
			}
			return checkAfter() ?? {
				ms: maxMs,
				skipped: false
			};
		}
		const rect = await this.settleRect();
		const waitForChange = maxMs >= 4e3;
		const settlePromise = this.helper.call("settle", {
			x: rect.x,
			y: rect.y,
			width: rect.width,
			height: rect.height,
			minMs: 300,
			maxMs,
			intervalMs: 80,
			quietMs: 700,
			quickQuietMs: 300,
			...waitForChange ? {
				waitForChange: true,
				checkpointMs: 3500,
				noChangeMaxMs: Math.min(maxMs, 3e3)
			} : {}
		}, maxMs + 1e4).catch(() => null);
		const abortPromise = new Promise((resolve) => {
			if (waitSignal.aborted) {
				resolve("aborted");
				return;
			}
			waitSignal.addEventListener("abort", () => resolve("aborted"), { once: true });
		});
		const raced = await Promise.race([settlePromise, abortPromise]);
		const early = checkAfter();
		if (early) return early;
		if (raced !== "aborted" && raced?.skipped === true) return {
			ms: Date.now() - started,
			skipped: true
		};
		if (raced === null) {
			const rem = Math.max(0, maxMs - (Date.now() - started));
			if (rem > 0) try {
				await setTimeout$1(rem, void 0, { signal: waitSignal });
			} catch (err) {
				const earlyAfter = checkAfter();
				if (earlyAfter) return earlyAfter;
				throw err;
			}
		}
		const earlyEnd = checkAfter();
		if (earlyEnd) return earlyEnd;
		const changed = raced !== "aborted" && raced !== null ? raced.changed : void 0;
		const checkpoint = raced !== "aborted" && raced !== null ? raced.checkpoint : void 0;
		return {
			ms: Date.now() - started,
			skipped: false,
			...changed !== void 0 ? { changed } : {},
			...checkpoint !== void 0 ? { checkpoint } : {}
		};
	}
	/** Wait until the screen stops changing (bounded), instead of a fixed delay. */
	async settle(signal) {
		const s = this.settings();
		const rect = await this.settleRect();
		if (await this.helper.call("settle", {
			x: rect.x,
			y: rect.y,
			width: rect.width,
			height: rect.height,
			minMs: s.settleMs,
			maxMs: Math.max(s.settleMs, 2500),
			smallCapMs: 800
		}, 15e3).catch(() => null) === null) await setTimeout$1(s.settleMs, void 0, { signal });
		if (signal.aborted) throw new Error("Cancelled.");
	}
	async windowAt(point) {
		const win = await this.helper.call("window_at", { ...point });
		return typeof win.hwnd === "number" ? win : void 0;
	}
	async windows() {
		return this.helper.call("windows");
	}
	/** Windows when control started (hwnd -> minimized), and windows brought back from the tray since. */
	before;
	fromTray = /* @__PURE__ */ new Set();
	/** Remember the window layout at the start of a task, to tell what the agent opened or restored. */
	async noteStart() {
		const rows = await this.windows().catch(() => []);
		this.before = new Map((Array.isArray(rows) ? rows : []).map((row) => [row.hwnd, row.minimized]));
		this.fromTray.clear();
	}
	noteFromTray(hwnd) {
		this.fromTray.add(hwnd);
	}
	/** How a window relates to the layout before the task: opened by the agent, or restored from minimized / tray. */
	origin(win) {
		if (this.fromTray.has(win.hwnd)) return win.minimized ? void 0 : "tray";
		if (!this.before) return void 0;
		const was = this.before.get(win.hwnd);
		if (was === void 0) return "opened";
		return was && !win.minimized ? "minimized" : void 0;
	}
	/** Programs running without any visible window (closed to the system tray); `tray` = has a tray icon. */
	async backgroundApps(tray = true) {
		const rows = await this.helper.call("background", { tray }, 15e3).catch(() => []);
		return Array.isArray(rows) ? rows : [];
	}
	async cursor() {
		return this.helper.call("cursor");
	}
	/** Short description of the frontmost window, for result text. */
	async describeForeground() {
		const win = await this.foreground().catch(() => void 0);
		this.seen = win;
		if (this.isQuiet()) {
			const work = await this.workWindow();
			if (work && work.hwnd !== win?.hwnd) return `Working in ${work.exe} — "${work.title.slice(0, 80)}" in the background (${work.hidden ? "on the hidden background desktop: screenshots show it alone" : "screenshots draw it where it is"}); the user's foreground window is ${win ? `${win.exe} — "${win.title.slice(0, 60)}"` : "none"}.`;
		}
		if (!win) return "Foreground window: none (desktop).";
		return `Foreground window: ${win.exe} — "${win.title.slice(0, 80)}".`;
	}
	/** Enforce access control for read/observe surfaces (UIA, OCR, Set-of-Marks, CDP, clipboard). */
	assertReadable(call, win, verb = "read", requireGrant = false) {
		const s = this.settings();
		const reason = this.access.readDenial(call.session, win, s.accessMode, s.blockedApps, verb, requireGrant);
		if (reason) throw new Error(reason);
	}
	async assertAllowed(call, win, verb) {
		const s = this.settings();
		const reason = this.access.denial(call.session, win, s.accessMode, s.blockedApps, verb);
		if (reason) throw new Error(reason);
		if (win && s.harnessUrl && isBrowser(win) && win.className !== "#32770") {
			const shared = this.overlay.isRememberedWebWindow(win);
			const tab = await readBrowserTab(this.helper, win, shared);
			if (!shared && (typeof tab?.url !== "string" || !tab.tab) && !win.title.trim()) {
				const owner = (await this.windows().catch(() => [])).find((w) => w.pid === win.pid && w.hwnd !== win.hwnd && w.title.trim() && !w.minimized && !w.hidden && isBrowser(w));
				if (owner) {
					const ownerShared = this.overlay.isRememberedWebWindow(owner);
					const ownerTab = await readBrowserTab(this.helper, owner, ownerShared);
					if (typeof ownerTab?.url === "string" && ownerTab.tab && !isHarnessAddress(ownerTab.url, s.harnessUrl) && (!ownerShared || this.overlay.isWorkTab(call.agent, owner, ownerTab.tab))) return void 0;
				}
			}
			if (isHarnessAddress(tab?.url, s.harnessUrl) || shared && (!tab?.tab || !this.overlay.isWorkTab(call.agent, win, tab.tab))) throw new Error("The DeepSeek Harness Web tab is protected. Use open_application with the target URL to open a work tab in the current browser.");
			if (typeof tab?.url !== "string" || !tab.tab) throw new Error("Could not verify the active browser tab. Use open_application with the target URL or switch to a browser window with a visible address bar.");
			if (shared) return tab;
		}
	}
	checkWebContent(tab, point) {
		if (tab && (!tab.content || !contains$1(tab.content, point))) throw new Error("Only the work tab’s page content can be operated in the window containing DeepSeek Harness.");
	}
	/** Physical rectangles of the strokes the user drew with the no-go pen. */
	static noGoRects(sketch) {
		return noGoRects(sketch);
	}
	/**
	* Tie each new no-go zone to the window under it, so it follows that window
	* when it moves (the DSH card, the desktop and the taskbar stay screen zones).
	*/
	async bindNoGo() {
		const zones = this.overlay.noGoZones ?? [];
		for (const zone of zones) {
			if (zone.hwnd !== void 0) continue;
			const win = await this.windowAt({
				x: zone.x + zone.width / 2,
				y: zone.y + zone.height / 2
			}).catch(() => void 0);
			if (!win || isHostWindow(win) || isTransientShell(win) || /^(explorer|shellexperiencehost|searchhost)\.exe$/i.test(win.exe)) continue;
			zone.hwnd = win.hwnd;
			zone.dx = zone.x - win.x;
			zone.dy = zone.y - win.y;
		}
	}
	/** Move window-bound zones to where their window is now; drop those whose window closed. */
	async liveNoGo() {
		const zones = this.overlay.noGoZones ?? [];
		if (!zones.some((z) => z.hwnd !== void 0)) return zones;
		const rows = await this.windows().catch(() => void 0);
		if (!rows) return zones;
		let changed = false;
		const live = [];
		for (const zone of zones) {
			if (zone.hwnd === void 0) {
				live.push(zone);
				continue;
			}
			const win = rows.find((w) => w.hwnd === zone.hwnd);
			if (!win) {
				changed = true;
				continue;
			}
			if (win.minimized) {
				live.push(zone);
				continue;
			}
			const x = win.x + (zone.dx ?? 0), y = win.y + (zone.dy ?? 0);
			if (x !== zone.x || y !== zone.y) {
				changed = true;
				zone.x = x;
				zone.y = y;
			}
			live.push(zone);
		}
		if (changed) await this.overlay.setNoGo(live);
		return live;
	}
	/** Refuse input aimed inside an area the user marked off-limits this turn. */
	async guardNoGo(point) {
		if ((this.overlay.noGoZones ?? []).length === 0) return;
		if ((await this.liveNoGo()).some((z) => insideZone(point, z))) throw new Error("Blocked: the user marked this area off-limits (a red \"禁区\" outline) for the rest of this turn. Do not click, type or scroll there; find another way or ask the user in chat.");
	}
	/** Keys go to the focused control: refuse them when it lies in a no-go zone. */
	async guardNoGoFocus() {
		if ((this.overlay.noGoZones ?? []).length === 0) return;
		const field = await this.helper.call("focused_value", { maxChars: 64 }, 1500).catch(() => null);
		if (typeof field?.x !== "number" || typeof field.y !== "number" || typeof field.width !== "number" || typeof field.height !== "number") return;
		const f = {
			x: field.x,
			y: field.y,
			width: field.width,
			height: field.height
		};
		const area = Math.max(1, f.width * f.height);
		if ((await this.liveNoGo()).some((z) => {
			const w = Math.min(f.x + f.width, z.x + z.width) - Math.max(f.x, z.x);
			const h = Math.min(f.y + f.height, z.y + z.height) - Math.max(f.y, z.y);
			return w > 0 && h > 0 && w * h >= area / 2;
		})) throw new Error("Blocked: the focused control is inside an area the user marked off-limits (a red \"禁区\" outline) for the rest of this turn. Do not send keys to it; find another way or ask the user in chat.");
	}
	assertNotElevated(win, verb) {
		if (!win?.elevated) return;
		throw new Error(`Cannot ${verb} ${win.exe || "this window"} ("${win.title.slice(0, 60)}"): it is running as administrator (elevated), so Windows UIPI silently blocks input from this non-elevated plugin. Hand this step to the user with show_user, or run DeepSeek Harness as administrator.`);
	}
	async checkPointer(call, point, verb) {
		const target = point ?? await this.cursor();
		await this.guardNoGo(target);
		const hit = await this.windowAt(target);
		this.checkWebContent(await this.assertAllowed(call, hit, verb), target);
		if (!this.elevated) this.assertNotElevated(hit, verb);
		if (point && this.settings().windowChangeGuard && this.lastShotWindow) {
			const snap = this.lastShotWindow;
			const cur = await this.foreground().catch(() => void 0);
			if (cur && cur.hwnd === snap.hwnd) {
				if (Math.abs(cur.x - snap.x) > 24 || Math.abs(cur.y - snap.y) > 24 || Math.abs(cur.width - snap.width) > 24 || Math.abs(cur.height - snap.height) > 24) throw new Error(`WINDOW_CHANGED: ${cur.exe} ("${cur.title.slice(0, 50)}") moved or resized since your last screenshot. Take a fresh screenshot before clicking coordinates.`);
				if (point.x >= snap.x && point.x < snap.x + snap.width && point.y >= snap.y && point.y < snap.y + snap.height && hit && hit.hwnd !== snap.hwnd && hit.pid !== snap.pid && !isTransientShell(hit)) throw new Error(`WINDOW_CHANGED: (${point.x}, ${point.y}) is now covered by ${hit.exe} ("${hit.title.slice(0, 50)}") instead of ${snap.exe}. Take a fresh screenshot before clicking.`);
			}
		}
		return hit;
	}
	async checkKeyboard(call, verb) {
		await this.guardNoGoFocus();
		const window = await this.foreground();
		const tab = await this.assertAllowed(call, window, verb);
		if (!this.elevated) this.assertNotElevated(window, verb);
		if (tab && !tab.contentFocused) throw new Error("Focus a control in the work tab’s page before sending keyboard input.");
		return window;
	}
	async sendKeys(call, combos, holdMs) {
		const window = await this.checkKeyboard(call, "send keys to");
		const h = await this.helperFor(call, window, "send keys to");
		if (window && this.overlay.isRememberedWebWindow(window) && (holdMs !== void 0 || !safeSharedBrowserKeys(combos))) throw new Error("Browser and window shortcuts are protected in the window containing DeepSeek Harness.");
		const args = holdMs === void 0 ? {} : { holdMs };
		if (!this.settings().harnessUrl || !window || !isBrowser(window) || combos.length < 2) {
			await h.call("keys", {
				combos,
				...args
			}, holdMs === void 0 ? void 0 : 2e4);
			return;
		}
		for (const [index, combo] of combos.entries()) {
			if (index > 0) {
				await setTimeout$1(100, void 0, { signal: call.signal });
				await this.checkNamed(call, window);
				if (this.overlay.isRememberedWebWindow(window)) await this.checkKeyboard(call, "send keys to");
			}
			await h.call("keys", {
				combos: [combo],
				...args
			}, holdMs === void 0 ? void 0 : 2e4);
		}
	}
	/** Overlay status line for an action (Chinese, shown to the user). */
	static statusOf(input) {
		const at = input.target ? ` “${input.target.slice(0, 20)}”` : input.coordinate ? ` (${input.coordinate.join(", ")})` : "";
		switch (input.action) {
			case "screenshot": return "查看屏幕";
			case "zoom": return "放大查看";
			case "left_click": return `点击${at}`;
			case "double_click": return `双击${at}`;
			case "triple_click": return `三击${at}`;
			case "right_click": return `右键${at}`;
			case "middle_click": return `中键${at}`;
			case "mouse_move": return `移动鼠标${at}`;
			case "left_click_drag": return `拖动到${at}`;
			case "left_mouse_down": return "按下鼠标";
			case "left_mouse_up": return "松开鼠标";
			case "scroll": return `滚动 ${input.scroll_direction ?? "down"}${at}`;
			case "type": return `输入 “${(input.text ?? "").slice(0, 16)}${(input.text ?? "").length > 16 ? "…" : ""}”`;
			case "key": return `按键 ${input.text ?? ""}`;
			case "hold_key": return `按住 ${input.text ?? ""}`;
			case "wait": return input.until ? `等待 ${input.until.slice(0, 24)}${input.gone ? " 消失" : ""}` : "等待";
			case "cursor_position": return "读取光标位置";
			case "ui_action": return `语义操作 ${input.operation ?? "invoke"}${at}`;
		}
	}
	/**
	* Controls of the foreground window, in physical pixels. `where` picks the
	* window itself or its popups (open menus and flyouts are windows of their
	* own). They are read separately because scanning both costs a second or
	* more on a file dialog, and the control is nearly always in the window.
	*/
	async elements(where = "window", hwnd) {
		const result = await this.helper.call("ui", {
			...hwnd === void 0 ? {} : { hwnd },
			includeText: true,
			maxNodes: 400,
			...where === "popups" ? { popupsOnly: true } : {}
		}, 2e4);
		return Array.isArray(result.elements) ? result.elements : [];
	}
	/** Read visible text and physical bounding boxes via built-in Windows OCR. */
	async ocr(hwnd) {
		return this.helper.call("ocr", hwnd === void 0 ? {} : { hwnd }, 2e4);
	}
	/** Capture a Set-of-Marks annotated screenshot and cache indexed elements so `target: "#N"` works directly. */
	async marks(hwnd, max = 120, helper = this.helper) {
		await this.refreshDisplays();
		const display = await this.display();
		const budget = this.shotBudget("high");
		const out = screenshotSize(display, budget);
		const raw = await helper.call("marks", {
			...hwnd === void 0 ? {} : { hwnd },
			x: display.x,
			y: display.y,
			width: display.width,
			height: display.height,
			outWidth: out.width,
			outHeight: out.height,
			quality: budget.jpegQuality,
			maxNodes: Math.min(200, Math.max(10, max)),
			popups: true
		}, 3e4);
		const elements = Array.isArray(raw.elements) ? raw.elements : [];
		const shot = {
			data: Buffer.from(raw.data, "base64"),
			width: raw.width,
			height: raw.height
		};
		this.lastShot = {
			displayKey: displayKey(display),
			size: {
				width: shot.width,
				height: shot.height
			}
		};
		await this.remember();
		const winSnap = this.lastShotWindow;
		const markHwnd = typeof raw.hwnd === "number" ? raw.hwnd : winSnap?.hwnd;
		if (typeof markHwnd === "number") {
			const sameWin = winSnap && winSnap.hwnd === markHwnd;
			this.lastMarks = {
				hwnd: markHwnd,
				title: sameWin ? winSnap.title : String(raw.title ?? ""),
				x: sameWin ? winSnap.x : 0,
				y: sameWin ? winSnap.y : 0,
				width: sameWin ? winSnap.width : 0,
				height: sameWin ? winSnap.height : 0,
				at: Date.now(),
				elements
			};
		}
		return {
			window: raw,
			elements,
			shot
		};
	}
	/** Targeted C#-side UIA lookup; returns undefined if helper does not support `ui_find`. */
	async findElements(options, helper = this.helper) {
		const res = await helper.call("ui_find", {
			...options.hwnd === void 0 ? {} : { hwnd: options.hwnd },
			...options.automationId ? { automationId: options.automationId } : {},
			...options.role ? { role: options.role } : {},
			...options.name ? { name: options.name } : {},
			...options.query ? { query: options.query } : {},
			maxMatches: options.maxMatches ?? 24
		}, 6e3).catch(() => null);
		if (!res || !Array.isArray(res.elements)) return void 0;
		return {
			...res,
			elements: res.elements,
			...res.truncated !== void 0 ? { truncated: res.truncated } : {}
		};
	}
	/**
	* Look for a named control via tiered C#-side targeted UIA lookup:
	* 1. Exact AutomationId native PropertyCondition
	* 2. Exact Name (+ optional Role) native PropertyCondition
	* 3. Role + fuzzy query (accepting unique results only when not truncated)
	* 4. Full window UIA -> popup UIA -> Windows OCR fallback.
	*/
	async find(target, hwnd, allowOcr = true) {
		const parsed = parseTarget(target);
		if (parsed.automationId) {
			const fast = await this.findElements({
				...hwnd === void 0 ? {} : { hwnd },
				automationId: parsed.automationId,
				...parsed.role ? { role: parsed.role } : {},
				maxMatches: 24
			});
			if (fast && fast.elements.length > 0 && !fast.truncated) {
				const fastMatch = matchTarget(fast.elements, target);
				if (fastMatch.kind !== "missing") return fastMatch;
			}
		}
		if (parsed.name && !parsed.automationId) {
			const exact = await this.findElements({
				...hwnd === void 0 ? {} : { hwnd },
				name: parsed.name,
				...parsed.role ? { role: parsed.role } : {},
				maxMatches: 24
			});
			if (exact && exact.elements.length > 0 && !exact.truncated) {
				const exactMatch = matchTarget(exact.elements, target);
				if (exactMatch.kind !== "missing") return exactMatch;
			}
		}
		if (parsed.role && !parsed.automationId) {
			const fuzzy = await this.findElements({
				...hwnd === void 0 ? {} : { hwnd },
				role: parsed.role,
				...parsed.name ? { query: parsed.name } : {},
				maxMatches: 24
			});
			if (fuzzy && fuzzy.elements.length > 0 && !fuzzy.truncated) {
				const fuzzyMatch = matchTarget(fuzzy.elements, target);
				if (fuzzyMatch.kind !== "missing") return fuzzyMatch;
			}
		}
		const inWindow = await this.elements("window", hwnd).catch(() => []);
		const match = matchTarget(inWindow, target);
		if (match.kind !== "missing") return match;
		const inPopups = await this.elements("popups", hwnd).catch(() => []);
		if (inPopups.length > 0) {
			const second = matchTarget(inPopups, target);
			if (second.kind !== "missing") return second;
			const combined = matchTarget([...inWindow, ...inPopups], target);
			if (combined.kind !== "missing") return combined;
		}
		const trimmed = target.trim();
		if (!/^(id[:：]|#)/i.test(trimmed) && allowOcr) {
			const ocr = await this.ocr(hwnd).catch(() => void 0);
			if (ocr && Array.isArray(ocr.lines) && ocr.lines.length > 0) {
				const exactLabel = matchTarget(ocrLabelBoxes(ocr.lines, parsed.name).map((box) => ({
					...box,
					role: "Text",
					name: box.text
				})), target);
				if (exactLabel.kind !== "missing") return exactLabel;
				const ocrElements = [];
				for (const line of ocr.lines) {
					ocrElements.push({
						role: "Text",
						name: line.text,
						x: line.x,
						y: line.y,
						width: line.width,
						height: line.height
					});
					for (const word of line.words ?? []) if (word.text.trim() !== "" && word.text !== line.text) ocrElements.push({
						role: "Text",
						name: word.text,
						x: word.x,
						y: word.y,
						width: word.width,
						height: word.height
					});
				}
				const ocrMatch = matchTarget(ocrElements, target);
				if (ocrMatch.kind !== "missing") return ocrMatch;
			}
		}
		return inPopups.length === 0 ? match : matchTarget([...inWindow, ...inPopups], target);
	}
	/**
	* Where a named control is. It may still be appearing (the menu just
	* opened), so look again for a few seconds before giving up; an ambiguous
	* name fails at once, with the candidates, rather than clicking a guess.
	*/
	async locate(target, signal, waitMs = TARGET_WAIT_MS, session) {
		const started = Date.now();
		const markMatch = /^#(\d+)$/.exec(target.trim());
		let lastOcrAt = 0;
		for (;;) {
			if (signal.aborted) throw new Error("Cancelled.");
			const window = await this.targetWindow(session);
			if (!window) throw new Error("No foreground window for the named target.");
			if (markMatch) {
				const idx = Number.parseInt(markMatch[1], 10);
				const snap = this.lastMarks;
				if (snap) {
					const expired = Date.now() - snap.at > 45e3;
					const moved = snap.width > 0 && snap.height > 0 && (Math.abs(window.x - snap.x) > 16 || Math.abs(window.y - snap.y) > 16 || Math.abs(window.width - snap.width) > 16 || Math.abs(window.height - snap.height) > 16);
					const userIntervened = !this.isQuiet(session) && (this.overlay.userTypedSince?.(snap.at) === true || this.overlay.hasUserActions?.() === true);
					if (snap.hwnd !== window.hwnd || snap.title !== window.title || moved || expired || userIntervened) {
						this.lastMarks = void 0;
						throw new Error(`STALE_MARKS: Set-of-Marks #${idx} is no longer valid because the window or screen state changed. Call ui_elements({ marks: true }) again to refresh marks.`);
					}
					const marked = snap.elements.find((el, i) => (el.mark ?? i + 1) === idx);
					if (marked) return {
						point: {
							x: Math.round(marked.x + marked.width / 2),
							y: Math.round(marked.y + marked.height / 2)
						},
						element: marked,
						window
					};
					throw new Error(`No Set-of-Marks control #${idx} in the latest marks snapshot (1..${snap.elements.length}).`);
				}
				throw new Error(`STALE_MARKS: No active Set-of-Marks snapshot for #${idx} (marks expire after any action or window change). Call ui_elements({ marks: true }) first.`);
			}
			const allowOcr = lastOcrAt === 0 || Date.now() - lastOcrAt >= 750;
			const match = await this.find(target, window.hwnd, allowOcr);
			if (allowOcr) lastOcrAt = Date.now();
			if (match.kind === "found") {
				const el = match.element;
				return {
					point: {
						x: Math.round(el.x + el.width / 2),
						y: Math.round(el.y + el.height / 2)
					},
					element: el,
					window
				};
			}
			if (match.kind === "ambiguous") {
				const list = await Promise.all(match.candidates.map(async (el) => {
					const at = await this.toModel({
						x: el.x + el.width / 2,
						y: el.y + el.height / 2
					});
					return `${el.role} "${el.name}" @ (${at.x}, ${at.y})`;
				}));
				throw new Error(`target "${target}" matches ${match.candidates.length} controls: ${list.join("; ")}. Use one of these coordinates, or a more specific name.`);
			}
			if (Date.now() - started >= waitMs) {
				const near = match.suggestions.length ? ` Controls there now: ${match.suggestions.map((name) => `"${name.slice(0, 40)}"`).join(", ")}.` : " The window exposes no named controls; use coordinates from a screenshot.";
				throw new Error(`No control named "${target}" in the ${this.isQuiet(session) && this.work ? "work" : "foreground"} window.${near}`);
			}
			await setTimeout$1(POLL_MS, void 0, { signal });
		}
	}
	/**
	* A coordinate click that lands on bare background a few pixels from one small
	* control (a 14 px icon button, a radio dot) was almost surely meant for it: the
	* model's estimate from a downscaled screenshot is off by a few pixels. Move the
	* click to that control's centre. Text, fields and large controls are never
	* snapped to, and nothing moves when two controls are in reach.
	*/
	async snapToSmall(h, p, coordinate, win) {
		const step = await this.point([coordinate[0] + SNAP_MODEL_PX, coordinate[1]]).catch(() => void 0);
		const radius = Math.max(6, Math.min(40, step ? Math.abs(step.x - p.x) : 12));
		const res = await h.call("ui_point_probe", {
			x: p.x,
			y: p.y,
			radius,
			hwnd: win.hwnd
		}, 1500).catch(() => null);
		if (!res?.hit || res.clickable !== false || !SNAP_FROM.has(res.hit.role)) return void 0;
		const gap = (b) => Math.hypot(Math.max(b.x - p.x, 0, p.x - (b.x + b.width)), Math.max(b.y - p.y, 0, p.y - (b.y + b.height)));
		const reach = (res.near ?? []).filter((b) => b.enabled !== false && b.role !== "Edit" && b.width > 0 && b.height > 0 && Math.max(b.width, b.height) <= radius * SNAP_MAX_SIZE && gap(b) <= radius).sort((a, b) => gap(a) - gap(b));
		if (reach.length === 0 || reach.length > 1 && !(gap(reach[0]) <= radius / 2 && gap(reach[0]) * 2 < gap(reach[1]))) return void 0;
		const b = reach[0];
		const point = {
			x: Math.round(b.x + b.width / 2),
			y: Math.round(b.y + b.height / 2)
		};
		const m = await this.toModel(point);
		return {
			point,
			note: ` The point was ${Math.round(gap(b) * SNAP_MODEL_PX / radius) || 1} px off ${b.role}${b.name ? ` "${b.name.slice(0, 40)}"` : ""} on bare background, so the click went to its centre (${m.x}, ${m.y}).`
		};
	}
	/**
	* The model named what it means to click (`label`). Reading a coordinate off a
	* downscaled screenshot can be tens of pixels off; the name is not. When the point
	* is not on that control, find the control by its name (UIA, then OCR) and click
	* its centre: the nearest one when the name is on screen more than once.
	*/
	async aimAtLabel(h, p, label, win) {
		const want = normalizeName(label);
		if (!want) return void 0;
		const probe = await h.call("ui_point_probe", {
			x: p.x,
			y: p.y,
			radius: 2,
			hwnd: win.hwnd
		}, 1500).catch(() => null);
		const hitName = normalizeName(probe?.hit?.name ?? "");
		const inside = (b) => p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
		if (probe?.hit && hitName.includes(want) && (hitName.length <= want.length * 3 || probe.hit.width * probe.hit.height < 16e3)) return void 0;
		const match = await this.find(label, win.hwnd, true).catch(() => void 0);
		if (!match || match.kind === "missing") return {
			point: p,
			note: ` No control named "${label.slice(0, 40)}" was found, so the click went to the coordinate as given.`
		};
		const pool = match.kind === "found" ? [match.element] : match.candidates;
		const dist = (b) => Math.hypot(Math.max(b.x - p.x, 0, p.x - (b.x + b.width)), Math.max(b.y - p.y, 0, p.y - (b.y + b.height)));
		const sorted = [...pool].sort((a, b) => dist(a) - dist(b));
		const best = sorted[0];
		if (inside(best)) return void 0;
		if (sorted.length > 1 && !(dist(best) * 2 < dist(sorted[1]))) return {
			point: p,
			note: ` "${label.slice(0, 40)}" is on screen ${sorted.length} times and none is clearly nearest, so the click went to the coordinate as given.`
		};
		const point = {
			x: Math.round(best.x + best.width / 2),
			y: Math.round(best.y + best.height / 2)
		};
		const [from, to] = await Promise.all([this.toModel(p), this.toModel(point)]);
		const off = Math.round(Math.hypot(to.x - from.x, to.y - from.y));
		return {
			point,
			note: ` Your point (${from.x}, ${from.y}) was not on "${label.slice(0, 40)}"; it is at (${to.x}, ${to.y}), ${off} px away, so the click went there.`
		};
	}
	/** The point an action aims at: a named control, a coordinate, or nothing (the cursor). */
	async aim(input, call) {
		if (typeof input.target === "string" && input.target.trim() !== "") {
			const named = await this.locate(input.target, call.signal, TARGET_WAIT_MS, call.session);
			const { point, element } = named;
			return {
				point,
				named,
				label: ` on ${element.role} "${element.name.slice(0, 60)}"`
			};
		}
		if (input.coordinate) return {
			point: await this.point(input.coordinate),
			label: ` at (${input.coordinate.join(", ")})`
		};
		return {
			point: void 0,
			label: " at the cursor"
		};
	}
	async checkNamed(call, win) {
		const current = await this.foreground();
		if (current?.hwnd !== win.hwnd || current.pid !== win.pid) throw new Error("The named target window changed. Look again before acting.");
		return this.assertAllowed(call, current, "act on");
	}
	async checkNamedPoint(call, point, window, element) {
		await this.guardNoGo(point);
		this.checkWebContent(await this.checkNamed(call, window), point);
		const expectedHwnd = element.windowHwnd ?? window.hwnd;
		let hit = await this.windowAt(point);
		if (!hit || hit.pid !== window.pid || hit.hwnd !== expectedHwnd) {
			await setTimeout$1(180, void 0, { signal: call.signal });
			hit = await this.windowAt(point);
		}
		if (!hit || hit.pid !== window.pid || hit.hwnd !== expectedHwnd) throw new Error("Another window covers the named target. Look again before acting.");
		if (hit.hwnd !== window.hwnd && !isBrowser(window)) await this.assertAllowed(call, hit, "click");
		return hit;
	}
	async semanticAction(call, named, action) {
		const { window, element, point } = named;
		const hit = await this.checkNamedPoint(call, point, window, element);
		if (!element.runtimeId || hit.hwnd !== window.hwnd) return false;
		if (call.signal.aborted) throw new Error("Cancelled.");
		const result = await (await this.helperFor(call, window, action)).call("act", {
			hwnd: window.hwnd,
			pid: window.pid,
			...point,
			runtimeId: element.runtimeId,
			action
		}, 4e3);
		if (result?.performed === true) return true;
		if (result?.performed !== false) throw new Error("UI Automation did not confirm whether the action ran. Look again before retrying.");
		return false;
	}
	async namedClickPoint(call, target, named) {
		if (!named.element.runtimeId) {
			await this.checkNamedPoint(call, named.point, named.window, named.element);
			return named.point;
		}
		const live = await this.locate(target, call.signal, 0);
		if (live.window.hwnd !== named.window.hwnd || live.window.pid !== named.window.pid || live.element.runtimeId !== named.element.runtimeId || live.element.windowHwnd !== named.element.windowHwnd) throw new Error("The named control changed. Look again before acting.");
		await this.checkNamedPoint(call, live.point, live.window, live.element);
		return live.point;
	}
	/**
	* A press outside an open menu or flyout only closes it (light dismiss), so a
	* drag that starts there draws nothing (Paint's shape gallery left open).
	* Close such popups of the app under the start point with Esc first.
	* Returns how many Esc presses it took.
	*/
	async closePopupsOutside(h, win, start, signal) {
		const inside = (r) => start.x >= r.x && start.x < r.x + r.width && start.y >= r.y && start.y < r.y + r.height;
		let presses = 0;
		for (let i = 0; i < 3; i++) {
			const found = await h.call("popups", { hwnd: win.hwnd }, 2e3).catch(() => []);
			if (!Array.isArray(found) || found.length === 0) break;
			const mains = await this.windows().catch(() => []);
			const popups = found.filter((p) => !(Array.isArray(mains) ? mains : []).some((m) => m.hwnd === p.hwnd));
			if (popups.length === 0 || popups.some(inside)) break;
			const fg = await this.foreground().catch(() => void 0);
			if (!fg || fg.pid !== win.pid) break;
			await h.call("keys", { combos: [[27]] });
			presses++;
			await setTimeout$1(200, void 0, { signal });
		}
		return presses;
	}
	/** The window a wait is watching (the work window in quiet / background modes), if it is the user's app rather than DSH or a shell overlay. */
	async watchedWindow() {
		const win = (this.isQuiet() ? await this.workWindow().catch(() => void 0) : void 0) ?? await this.foreground().catch(() => void 0);
		if (!win || isHostWindow(win) || isTransientShell(win) || win.exe.toLowerCase() === "explorer.exe") return void 0;
		return win;
	}
	/** Whether `win` is still open; undefined when that cannot be told. */
	async alive(win) {
		const res = await this.helper.call("window_alive", {
			hwnd: win.hwnd,
			pid: win.pid
		}, 2e3).catch(() => null);
		return typeof res?.alive === "boolean" ? res.alive : void 0;
	}
	/**
	* The window the agent was working in closed while it waited (the user shut
	* the app or the browser): say so plainly, so the next step does not click
	* where it used to be.
	*/
	async goneNote(win) {
		if (!win || await this.alive(win) !== false) return "";
		return ` The window you were working in (${win.exe} "${win.title.slice(0, 60)}") was closed while you waited, most likely by the user. Do not act on where it was: the screenshot shows what is there now. If the task still needs it, reopen it (open_application, or browser open) and check what state it comes back in; if the user may have closed it on purpose, ask them before continuing.`;
	}
	/**
	* The user brought another app to the front while the agent waited (to answer
	* a message, look something up): the work window is still open but behind it,
	* and the next click or key would land in the user's window. Say which one.
	*/
	async focusNote(win) {
		if (!win || this.isQuiet()) return "";
		const fg = await this.foreground().catch(() => void 0);
		if (!fg || fg.hwnd === win.hwnd) return "";
		if (fg.pid === win.pid && (fg.className !== win.className || fg.className === "#32770")) return "";
		if (isHostWindow(fg) || isTransientShell(fg)) return "";
		if (await this.alive(win) === false) return "";
		return ` While you waited the user switched to another window (${fg.exe} "${fg.title.slice(0, 60)}"); the window you were working in (${win.exe} "${win.title.slice(0, 60)}") is still open behind it. The screenshot shows the user's window, not yours: do not click or type into it. If the user is still busy there, wait or ask them; once they are done, bring your window back (open_application or click its taskbar button) and check its state before continuing.`;
	}
	/** wait with `until`: done as soon as the window or control is there (or gone), or the user clicks "跳过等待". */
	async waitUntil(input, signal, wait) {
		const waitSignal = wait?.signal ?? signal;
		const until = (input.until ?? "").trim();
		const split = until.search(/[:：]/);
		const prefix = split > 0 ? until.slice(0, split).trim().toLowerCase() : "";
		const kind = prefix === "window" || prefix === "text" ? prefix : "target";
		const subject = (prefix === "window" || prefix === "target" || prefix === "text" ? until.slice(split + 1) : until).trim();
		if (subject === "") throw new Error("wait until needs \"window:<title or exe>\", \"target:<control name>\", or \"text:<window text>\".");
		const gone = input.gone === true;
		const timeout = Math.min(60, Math.max(.2, Number(input.duration ?? 10) || 10)) * 1e3;
		const needle = subject.toLowerCase();
		let suggestions = [];
		let firstSeen;
		const started = Date.now();
		const skipMsg = () => `Wait for "${subject}" skipped early by the user after ${((Date.now() - started) / 1e3).toFixed(1)}s — inspect the new screenshot and continue now.`;
		const textWindow = kind === "text" ? (this.isQuiet() ? await this.workWindow() : void 0) ?? await this.foreground() : void 0;
		if (kind === "text" && !textWindow) throw new Error("No foreground window to observe for text.");
		const textTab = textWindow && isBrowser(textWindow) ? (await readBrowserTab(this.helper, textWindow))?.tab : void 0;
		const stillMs = kind === "window" ? WAIT_STILL_WINDOW_MS : WAIT_STILL_MS;
		const watchRect = await this.settleRect().catch(() => void 0);
		let lastMotion = started;
		let lastText;
		const noteMotion = async () => {
			if (!watchRect) return;
			const delta = await this.helper.call("frame_delta", {
				...watchRect,
				key: "wait"
			}, 3e3).catch(() => void 0);
			if (!delta || typeof delta.changed !== "number" || delta.busy === true || delta.busy === void 0 && delta.changed >= .002) lastMotion = Date.now();
		};
		const present = async () => {
			if (textWindow) {
				const limit = Math.max(100, Math.min(1500, timeout - (Date.now() - started)));
				if (textTab && (await readBrowserTab(this.helper, textWindow))?.tab !== textTab) return void 0;
				const result = await this.helper.call("text", {
					hwnd: textWindow.hwnd,
					timeoutMs: limit,
					tail: 2e4
				}, limit + 1500).catch(() => void 0);
				if (!result || result.hwnd !== textWindow.hwnd || result.pid !== textWindow.pid || result.source === "none") return void 0;
				if (textTab && (await readBrowserTab(this.helper, textWindow))?.tab !== textTab) return void 0;
				if (lastText !== void 0 && result.text !== lastText) lastMotion = Date.now();
				lastText = result.text;
				const found = result.text.toLowerCase().includes(needle);
				return !found && result.truncated && gone ? void 0 : found;
			}
			if (kind === "window") {
				const matches = (win) => win.title.toLowerCase().includes(needle) || win.exe.toLowerCase().includes(needle) || appMatches(subject, win);
				const fg = await this.foreground().catch(() => void 0);
				if (fg && matches(fg)) return true;
				const rows = await this.windows().catch(() => []);
				const found = (Array.isArray(rows) ? rows : []).filter((win) => !win.minimized && matches(win));
				if (gone || found.length === 0) return found.length > 0;
				if (found.some((win) => win.foreground === true)) return true;
				if (fg && found.some((win) => win.hwnd === fg.hwnd || win.pid === fg.pid)) return true;
				firstSeen ??= Date.now();
				return Date.now() - firstSeen > 1500;
			}
			const match = await this.find(subject, this.isQuiet() ? (await this.workWindow())?.hwnd : void 0);
			if (match.kind === "missing") suggestions = match.suggestions;
			return match.kind !== "missing";
		};
		for (;;) {
			if (wait?.controlStopped()) throw new Error(CONTROL_STOPPED_MESSAGE);
			if (signal.aborted) throw new Error("Cancelled.");
			if (wait?.skipped()) return skipMsg();
			const found = await present();
			if (found === void 0 && textWindow) {
				const gone = await this.goneNote(textWindow);
				if (gone) return `Stopped waiting for text "${subject}" after ${((Date.now() - started) / 1e3).toFixed(1)}s.${gone}`;
			}
			if (wait?.controlStopped()) throw new Error(CONTROL_STOPPED_MESSAGE);
			if (signal.aborted) throw new Error("Cancelled.");
			if (wait?.skipped()) return skipMsg();
			if (found !== void 0 && found !== gone) {
				const text = `${kind === "window" ? "Window" : kind === "text" ? "Text" : "Control"} "${subject}" ${gone ? "is gone" : "is there"} after ${((Date.now() - started) / 1e3).toFixed(1)}s.`;
				await this.settle(signal);
				return text;
			}
			await noteMotion();
			if (found !== void 0 && Date.now() - lastMotion >= stillMs && !wait?.skipped()) {
				const what = `${kind === "window" ? "window" : kind === "text" ? "text" : "control"} "${subject}"`;
				return `Stopped waiting after ${((Date.now() - started) / 1e3).toFixed(1)}s: the screen has not changed for ${Math.round(stillMs / 1e3)}s and ${what} ${gone ? "is still there" : "has not appeared"}. The page has most likely finished — check the screenshot instead of waiting again; ${gone ? "this text may be a permanent part of the page (a button or label), so it never disappears." : "it may be worded differently or never appear."}`;
			}
			if (Date.now() - started >= timeout) {
				const near = !gone && kind === "target" && suggestions.length ? ` Controls there now: ${suggestions.map((name) => `"${name.slice(0, 40)}"`).join(", ")}.` : "";
				throw new Error(`Timed out after ${Math.round(timeout / 1e3)}s waiting for ${kind === "window" ? "window" : kind === "text" ? "text" : "control"} "${subject}" to ${gone ? "disappear" : "appear"}.${near}`);
			}
			try {
				await setTimeout$1(POLL_MS, void 0, { signal: waitSignal });
			} catch (err) {
				if (wait?.controlStopped()) throw new Error(CONTROL_STOPPED_MESSAGE);
				if (wait?.skipped()) return skipMsg();
				if (signal.aborted) throw new Error("Cancelled.");
				throw err;
			}
		}
	}
	/** Drain buffered physical user actions and format them in screenshot coordinates for the model. */
	async drainUserActionNotes() {
		if (!this.settings().reportUserActions) return "";
		return this.formatUserActions(this.overlay.drainUserActions?.() ?? []);
	}
	/** Format physical user takeover actions into concise screenshot-coordinate context for the model. */
	async formatUserActions(actions) {
		if (actions.length === 0) return "";
		return `\nRecent user actions during takeover (screenshot coordinates):\n${(await this.userActionLines(actions)).join("\n")}\nRespect what the user just did and adapt your plan accordingly (do not undo or overwrite their changes).`;
	}
	/** One numbered line per physical user action, in screenshot coordinates. */
	async userActionLines(actions) {
		const lines = [];
		for (const [index, a] of actions.entries()) {
			const coord = a.x !== void 0 && a.y !== void 0 ? await this.toModel({
				x: a.x,
				y: a.y
			}).then((p) => ` at (${p.x}, ${p.y})${p.offscreen ? " (other display)" : ""}`).catch(() => "") : "";
			const win = a.exe ? ` in ${a.exe}${a.title ? ` ("${a.title.slice(0, 50)}")` : ""}` : "";
			const target = a.password ? "PasswordField" : a.role && a.name ? `${a.role} "${a.name}"` : a.name ? `"${a.name}"` : a.role ?? "";
			let desc;
			if (a.kind === "double_click") desc = `Double-clicked${target ? ` ${target}` : ""}${coord}${win}`;
			else if (a.kind === "click") desc = `${a.button === "right" ? "Right-clicked" : a.button === "middle" ? "Middle-clicked" : "Left-clicked"}${target ? ` ${target}` : ""}${coord}${win}`;
			else if (a.kind === "scroll") desc = `Scrolled ${a.direction ?? "down"}${coord}${win}`;
			else desc = `Typed${a.keys && a.keys > 1 ? ` (${a.keys} keys)` : ""}${target ? ` into ${target}` : ""}${win}`;
			lines.push(`${index + 1}. ${desc}`);
		}
		return lines;
	}
	/** Compare the focused field with what was just typed (ValuePattern only; rich editors report 'sent'). */
	async readBackTyped(text, helper = this.helper) {
		const field = await helper.call("focused_value", { maxChars: Math.min(2e4, text.length + 4e3) }, 1500).catch(() => null);
		if (!field?.readable) return {
			verification: "sent",
			note: ""
		};
		if (typedTextLanded(text, field.value ?? "")) return {
			verification: "observed",
			note: " Verified: the focused field contains it."
		};
		return {
			verification: "unconfirmed",
			note: ` Unconfirmed: the focused ${`${field.role || "field"}${field.name ? ` "${field.name.slice(0, 40)}"` : ""}`} does not show the typed text (autocomplete, an input method or a different focus may have taken it). Check before continuing.`
		};
	}
	/** Run one action. Returns text plus an image for screenshot/zoom. */
	async run(input, call) {
		if (call.signal.aborted) throw new Error("Cancelled.");
		await this.overlay.begin(call.agent, Computer.statusOf(input));
		const { action } = input;
		const s = this.settings();
		const mode = this.mode(call.session);
		const quiet = mode === "quiet" || mode === "background";
		if (quiet) this.overlay.drainUserActions?.();
		const wasPaused = this.overlay.paused;
		if (await this.overlay.yieldToUser(call.signal, s.pauseOnUserInput && INPUT.has(action) && !quiet) && INPUT.has(action)) {
			await this.overlay.begin(call.agent, Computer.statusOf(input));
			const drained = s.reportUserActions ? this.overlay.drainUserActions?.() ?? [] : [];
			const userNotes = await this.formatUserActions(drained);
			const feedback = this.overlay.takeFeedbackNote?.() ?? "";
			return {
				text: `Not done: ${feedback ? "you waited while the user gave you feedback on the screen" : wasPaused ? "the user paused computer use (Esc) and has now resumed" : drained.some((a) => a.kind === "click" || a.kind === "double_click" || a.kind === "scroll") ? "the user took over with mouse/keyboard, so you waited until they finished" : "the user was typing on the keyboard, so you were paused until they stopped"}. ${action} was NOT performed.${feedback ? ` ${feedback}` : ""}${userNotes}\nLook at the new screenshot and re-plan before acting.`,
				...call.vision ? { image: await this.screenshot() } : {},
				skipped: true
			};
		}
		if (!quiet && s.pauseOnUserInput && s.reportUserActions && INPUT.has(action) && this.overlay.hasUserActions?.()) {
			const drained = this.overlay.drainUserActions?.() ?? [];
			const userNotes = await this.formatUserActions(drained);
			await this.overlay.status("检测到你刚操作了桌面，同步给 AI");
			return {
				text: `Not done: the user intervened on the desktop before this step. ${action} was NOT performed.${userNotes}\nLook at the new screenshot and re-plan before acting.`,
				...call.vision ? { image: await this.screenshot() } : {},
				skipped: true
			};
		}
		if (!quiet && s.pauseOnUserInput && INPUT.has(action)) {
			const changed = await this.foregroundChanged();
			if (changed && !isHostWindow(changed) && !isTransientShell(changed)) {
				await this.overlay.status("检测到窗口切换，重新查看屏幕");
				const drained = s.reportUserActions ? this.overlay.drainUserActions?.() ?? [] : [];
				const userNotes = await this.formatUserActions(drained);
				const image = call.vision ? await this.screenshot() : void 0;
				if (!image) this.seen = changed;
				return {
					text: `Not done: since your last look the foreground window changed to ${changed.exe} ("${changed.title.slice(0, 60)}") without you acting, most likely the user opened it. ${action} was NOT performed.${userNotes}\nLook at the new screenshot and decide whether to continue there, switch back, or ask the user.`,
					...image ? { image } : {},
					skipped: true
				};
			}
		}
		const behind = this.leftBehind;
		if (behind && action !== "wait") this.leftBehind = void 0;
		if (behind && !quiet && INPUT.has(action) && action !== "ui_action") {
			const fg = await this.foreground().catch(() => void 0);
			if (behind.gone || !fg || fg.hwnd !== behind.win.hwnd) {
				const there = fg && !isHostWindow(fg) ? `${fg.exe} ("${fg.title.slice(0, 60)}")` : "whatever window is there now";
				const what = behind.gone ? "was closed" : "is behind the window the user switched to";
				return {
					text: `Not done: ${action} was NOT performed. Your last wait reported that the window you were working in (${behind.win.exe} "${behind.win.title.slice(0, 60)}") ${what}, so this ${action} would land in ${there}. If that is really where you mean to act, look at the screenshot and repeat it; otherwise reopen or switch back to your window first, or ask the user.`,
					...call.vision ? { image: await this.screenshot() } : {},
					skipped: true
				};
			}
		}
		if (INPUT.has(action)) this.seen = void 0;
		if (quiet && MUTATING.has(action)) {
			const done = await this.quietAction(input, call);
			if (done) return done;
			if (mode === "background") throw new Error(`NEEDS_FOREGROUND: ${action} cannot be done here without the user's mouse, keyboard or foreground window, and background mode forbids taking them.${this.quietNote} Try a background route first (target a named control or ui_action, click a field and type into it, or an app's own tool). If there is none, call request_access with foreground: true: the user is asked in DeepSeek Harness to let you use the foreground for this turn.`);
			return this.borrow(call, () => this.perform(input, call));
		}
		return this.perform(input, call);
	}
	/**
	* Quiet mode, when a step has no background route: wait until the user's hands
	* are off the keyboard and mouse, bring the work window forward, act, then put
	* the user's window and pointer back.
	*/
	async borrow(call, work) {
		await this.overlay.yieldToUser(call.signal, true);
		const prev = await this.foreground().catch(() => void 0);
		const cursor = await this.cursor().catch(() => void 0);
		const target = await this.workWindow();
		if (target && prev?.hwnd !== target.hwnd) {
			await this.overlay.status("借用前台片刻，马上还给你");
			if ((await this.focus(target).catch(() => void 0))?.focused) await setTimeout$1(80, void 0, { signal: call.signal });
		}
		let outcome;
		try {
			outcome = await work();
		} finally {
			await setTimeout$1(120);
			const now = await this.foreground().catch(() => void 0);
			if (now && now.hwnd !== prev?.hwnd && now.hwnd !== target?.hwnd && !isHostWindow(now) && !isTransientShell(now)) this.setWork(now);
			else if (!target && now && !isHostWindow(now)) this.setWork(now);
			if (cursor) await this.helper.call("move", { ...cursor }).catch(() => void 0);
			if (prev && now?.hwnd !== prev.hwnd) await this.focus(prev).catch(() => void 0);
		}
		return {
			...outcome,
			text: `${outcome.text} (Borrowed the foreground for this step, then gave it back to the user.)`
		};
	}
	/** The window a background action at `p` goes to: the work window if `p` is in it, else the window there. */
	async quietWindowAt(p) {
		const work = await this.workWindow();
		if (work && !work.minimized && contains$1(work, p)) return work;
		const hit = await this.windowAt(p);
		return hit && !isHostWindow(hit) && !isTransientShell(hit) ? hit : void 0;
	}
	/**
	* Quiet / background modes: do the action inside its window through UI
	* Automation (or the control's own messages), leaving the user's foreground,
	* pointer and keyboard alone. Undefined when it has no background route.
	*/
	async quietAction(input, call) {
		this.quietNote = "";
		const before = await this.foreground().catch(() => void 0);
		const outcome = await this.quietRoute(input, call);
		if (outcome) await this.keepForeground(before);
		return outcome;
	}
	/**
	* Some controls activate their window when pressed through UI Automation
	* (Win32 buttons click themselves with a simulated mouse press). Give the
	* user's window back; a dialog the step opened becomes the work window.
	*/
	async keepForeground(before) {
		if (!before) return;
		const now = await this.foreground().catch(() => void 0);
		if (!now || now.hwnd === before.hwnd || isTransientShell(now)) return;
		const work = this.work;
		if (isHostWindow(now) || work && now.pid !== work.pid) return;
		if (work && now.hwnd !== work.hwnd) {
			const rows = await this.windows().catch(() => []);
			const top = Array.isArray(rows) ? rows.find((win) => win.hwnd === now.hwnd) : void 0;
			if (top && top.width >= 120 && top.height >= 60) this.setWork(top);
		}
		await this.focus(before).catch(() => void 0);
	}
	/** Why the last action had no background route, for the NEEDS_FOREGROUND message. */
	quietNote = "";
	/**
	* A Chromium-based window (browsers, Electron apps) that is fully covered
	* pauses its page: input sent in the background would wait until it shows.
	*/
	async pausedWhenCovered(win) {
		if (!win.className?.startsWith("Chrome_WidgetWin")) return false;
		if ((await this.helper.call("occluded", { hwnd: win.hwnd }, 3e3).catch(() => null))?.occluded !== true) return false;
		this.quietNote = ` ${win.exe} is Chromium-based and fully covered by other windows, so it pauses its page and background input would only run once it shows.`;
		return true;
	}
	async quietRoute(input, call) {
		const { action } = input;
		const s = this.settings();
		const bg = (args) => this.helper.call("act_bg", args, 8e3);
		const desc = (r, fallback) => r?.name ? `${r.role || "control"} "${r.name.slice(0, 50)}"` : r?.role || fallback;
		const where = async (input) => {
			const { point, label, named } = await this.aim(input, call);
			if (named) {
				await this.guardNoGo(named.point);
				await this.assertAllowed(call, named.window, "act on");
				if (await this.pausedWhenCovered(named.window)) return void 0;
				const args = named.element.runtimeId ? { runtimeId: named.element.runtimeId } : {
					x: named.point.x,
					y: named.point.y
				};
				return {
					win: named.window,
					args: {
						hwnd: named.element.windowHwnd ?? named.window.hwnd,
						...args
					},
					point: named.point,
					label,
					named: true,
					password: named.element.password === true
				};
			}
			if (!point) return void 0;
			await this.guardNoGo(point);
			const win = await this.quietWindowAt(point);
			if (!win || await this.pausedWhenCovered(win)) return void 0;
			this.checkWebContent(await this.assertAllowed(call, win, "act on"), point);
			return {
				win,
				args: {
					hwnd: win.hwnd,
					x: point.x,
					y: point.y
				},
				point,
				label,
				named: false,
				password: false
			};
		};
		switch (action) {
			case "left_click": {
				if (parseModifiers(input.modifiers ?? input.text).length > 0) return void 0;
				const at = await where(input);
				if (!at) return void 0;
				const prefer = !at.named ? this.backendStats.preferredBgClick(at.win.exe) : void 0;
				const t0 = Date.now();
				const r = await bg({
					...at.args,
					action: "click",
					...prefer ? { prefer } : {}
				});
				const latencyMs = Date.now() - t0;
				const fgAwayMs = r?.foregroundAwayMs ?? r?.foregroundTakenMs;
				this.backendStats.record({
					app: at.win.exe,
					controlType: r?.role,
					action: "click",
					backend: mechanismToBackend(r?.mechanism, prefer === "post_click" ? "post_click" : "uia"),
					ok: r?.performed === true,
					latencyMs,
					...fgAwayMs !== void 0 ? { fgAwayMs } : {}
				});
				if (r?.performed !== true) return void 0;
				this.setWork(at.win);
				this.noteClick(at.point, void 0, "uia", {
					session: call.session,
					hwnd: at.win.hwnd,
					...r.name ? { name: r.name } : {}
				});
				if (r.editable) {
					this.field = {
						hwnd: Number(at.args.hwnd),
						x: at.point.x,
						y: at.point.y,
						...typeof at.args.runtimeId === "string" ? { runtimeId: at.args.runtimeId } : {}
					};
					return { text: r.mechanism === "post_click" ? `Clicked into ${desc(r, "text field")}${at.label} in the background; type now goes into it.` : `Picked ${desc(r, "text field")}${at.label} for typing, in the background (nothing was clicked; type now goes into it).` };
				}
				return { text: `Clicked ${desc(r, "control")}${at.label} in the background (${r.mechanism}); the user's foreground and pointer were not touched.` };
			}
			case "type": {
				const text = input.text ?? "";
				if (text === "") throw new Error("type needs text.");
				let args;
				let win;
				if (input.target || input.coordinate) {
					const at = await where(input);
					if (!at) return void 0;
					if (s.protectPasswords && at.password) throw new Error("Refused to type into a password field. Circle the field for the user with show_user (wait: true) so they type it themselves, then continue.");
					args = at.args;
					win = at.win;
				} else if (this.field) {
					const work = await this.workWindow();
					if (!work || await this.pausedWhenCovered(work)) return void 0;
					await this.assertAllowed(call, work, "type into");
					await this.guardNoGo({
						x: this.field.x,
						y: this.field.y
					});
					args = {
						hwnd: this.field.hwnd,
						...this.field.runtimeId ? { runtimeId: this.field.runtimeId } : {
							x: this.field.x,
							y: this.field.y
						}
					};
					win = work;
				}
				if (!args) return void 0;
				const t0 = Date.now();
				const r = await bg({
					...args,
					action: "type",
					text,
					replace: input.replace === true
				});
				const latencyMs = Date.now() - t0;
				const fgAwayMs = r?.foregroundAwayMs ?? r?.foregroundTakenMs;
				if (win) this.backendStats.record({
					app: win.exe,
					controlType: r?.role,
					action: "type",
					backend: mechanismToBackend(r?.mechanism, "uia"),
					ok: r?.performed === true && r?.verified !== false,
					latencyMs,
					...fgAwayMs !== void 0 ? { fgAwayMs } : {}
				});
				if (r?.performed !== true) return void 0;
				if (win) this.setWork(win);
				const check = r.verified === false ? " (could not read the text back: check the screenshot)" : "";
				return {
					text: `Typed ${text.length} characters into ${desc(r, "the field")} in the background${input.replace === true ? " (replaced existing text)" : ""}.${check}`,
					...r.verified === void 0 ? {} : { verification: r.verified ? "verified" : "unverified" }
				};
			}
			case "scroll": {
				const { point } = await this.aim(input, call);
				const work = await this.workWindow();
				const p = point ?? (work ? {
					x: Math.round(work.x + work.width / 2),
					y: Math.round(work.y + work.height / 2)
				} : void 0);
				if (!p) return void 0;
				await this.guardNoGo(p);
				const win = await this.quietWindowAt(p);
				if (!win || await this.pausedWhenCovered(win)) return void 0;
				await this.assertAllowed(call, win, "scroll");
				const amount = Math.max(1, Math.min(30, Math.round(input.scroll_amount ?? 3)));
				const direction = input.scroll_direction ?? "down";
				const dy = direction === "down" ? amount : direction === "up" ? -amount : 0;
				const dx = direction === "right" ? amount : direction === "left" ? -amount : 0;
				const t0 = Date.now();
				const r = await bg({
					hwnd: win.hwnd,
					x: p.x,
					y: p.y,
					action: "scroll",
					dx,
					dy
				});
				const latencyMs = Date.now() - t0;
				this.backendStats.record({
					app: win.exe,
					controlType: r?.role,
					action: "scroll",
					backend: mechanismToBackend(r?.mechanism, "wheel_message"),
					ok: r?.performed === true,
					latencyMs
				});
				if (r?.performed !== true) return void 0;
				this.setWork(win);
				return { text: `Scrolled ${direction} ${amount} in the background (${r.mechanism}).` };
			}
			case "ui_action": {
				if (typeof input.target !== "string" || input.target.trim() === "") return void 0;
				const op = input.operation ?? "invoke";
				if (op === "focus") return void 0;
				const { window, element, point } = await this.locate(input.target, call.signal, TARGET_WAIT_MS, call.session);
				if (!element.runtimeId || await this.pausedWhenCovered(window)) return void 0;
				await this.guardNoGo(point);
				await this.assertAllowed(call, window, "act on");
				if (op === "set_value" && s.protectPasswords && element.password) throw new Error("Refused to set value on a password field. Circle the field for the user with show_user (wait: true) so they type it themselves, then continue.");
				const res = await this.helper.call("act", {
					hwnd: element.windowHwnd ?? window.hwnd,
					pid: window.pid,
					...point,
					runtimeId: element.runtimeId,
					action: op,
					background: true,
					...op === "set_checked" ? { checked: input.checked !== false } : {},
					...op === "set_value" ? { value: input.value ?? input.text ?? "" } : {}
				}, 6e3);
				if (res?.performed !== true) return void 0;
				this.setWork(window);
				const suffix = res.verified === false ? " (unverified: look at the screenshot)" : "";
				return {
					text: `${op} on ${element.role} "${element.name.slice(0, 50)}" done in the background.${suffix}`,
					...res.verified === void 0 ? {} : { verified: res.verified }
				};
			}
			default: return;
		}
	}
	async perform(input, call) {
		const { action } = input;
		const s = this.settings();
		const report = s.reportUserActions && !this.isQuiet(call.session);
		if (KEYBOARD.has(action)) await this.refocusFromHost();
		if (!LOOK_ONLY.has(action)) this.overlay.breakWaitChain?.();
		try {
			switch (action) {
				case "screenshot": {
					const drained = report ? this.overlay.drainUserActions?.() ?? [] : [];
					const userNotes = await this.formatUserActions(drained);
					const shot = await this.takeScreenshot({
						force: input.force === true || drained.length > 0,
						...input.detail ? { detail: input.detail } : {}
					});
					if (shot === "unchanged") return { text: `Screenshot unchanged for display ${this.currentIndex}: the screen looks identical to your previous screenshot (pass force: true to capture anyway).${userNotes}` };
					const detailNote = input.detail === "low" ? ` (low detail — coordinates are in ${shot.width}x${shot.height} space until the next standard screenshot)` : "";
					return {
						text: `Screenshot ${shot.width}x${shot.height} of display ${this.currentIndex}.${detailNote}${userNotes}`,
						image: shot
					};
				}
				case "zoom": {
					const shot = await this.zoom(input.region, {
						force: input.force === true,
						...input.detail ? { detail: input.detail } : {}
					});
					if (shot === "unchanged") return { text: `Zoomed view of region [${(input.region ?? []).join(", ")}] is unchanged from your previous zoom of this region (pass force: true to capture anyway).` };
					return {
						text: `Zoomed view of region [${(input.region ?? []).join(", ")}] at ${shot.width}x${shot.height}. The top/left tick ruler shows exact full-screenshot coordinates you can pass directly to click (do NOT use zoomed image pixel offsets).`,
						image: shot
					};
				}
				case "cursor_position": {
					const p = await this.toModel(await this.cursor());
					return { text: `Cursor at (${p.x}, ${p.y})${p.offscreen ? " — on another display" : ""}.` };
				}
				case "wait": {
					const wait = this.overlay.beginWait?.(call.signal, "screen");
					try {
						if (wait?.ready) await wait.ready;
						if (input.until) return { text: await this.waitUntil(input, call.signal, wait) };
						const seconds = Math.min(30, Math.max(0, Number(input.duration ?? 1) || 0));
						const watched = await this.watchedWindow();
						const res = await this.waitForQuiet(seconds * 1e3, call.signal, wait);
						const gone = await this.goneNote(watched);
						this.leftBehind = gone && watched ? {
							win: watched,
							gone: true
						} : void 0;
						if (gone) return { text: `Waited ${(res.ms / 1e3).toFixed(1)}s.${gone}` };
						const moved = await this.focusNote(watched);
						if (moved && watched) this.leftBehind = {
							win: watched,
							gone: false
						};
						const said = (text) => ({ text: text + moved });
						if (res.skipped) return said(`Wait skipped early by the user after ${(res.ms / 1e3).toFixed(1)}s — inspect the new screenshot and continue now.`);
						if (res.checkpoint === true && res.changed === true) return said(`Waited ${(res.ms / 1e3).toFixed(1)}s (screen updated — progress checkpoint while still changing; act now if ready, or wait again if still loading).`);
						if (res.checkpoint === true && res.changed === false) return said(`Waited ${(res.ms / 1e3).toFixed(1)}s (no major visual change yet — check the screenshot; act if already ready, or wait again).`);
						if (res.changed === true && res.ms < seconds * 1e3 - 200) return said(`Waited ${(res.ms / 1e3).toFixed(1)}s (screen updated and settled).`);
						if (res.changed === false && seconds >= 4) return said(`Waited ${seconds}s (no major visual change detected).`);
						return said(res.ms < seconds * 1e3 - 200 ? `Waited ${(res.ms / 1e3).toFixed(1)}s (the screen settled early).` : `Waited ${seconds}s.`);
					} finally {
						wait?.done();
					}
				}
				case "mouse_move": {
					const { point: p, label } = await this.aim(input, call);
					if (!p) throw new Error("mouse_move needs coordinate or target.");
					const hitWin = await this.windowAt(p).catch(() => void 0);
					await (await this.helperFor(call, hitWin, "move mouse over", false)).call("move", { ...p });
					return { text: `Moved the mouse${label.replace(/^ (at|on)/, " to")}.` };
				}
				case "left_click":
				case "right_click":
				case "middle_click":
				case "double_click":
				case "triple_click": {
					const { point, label, named } = await this.aim(input, call);
					let p = point;
					const hitWin = !named ? await this.checkPointer(call, p, "click") : void 0;
					const targetWin = named?.window ?? hitWin;
					const h = await this.helperFor(call, targetWin, "click");
					const button = action === "right_click" ? "right" : action === "middle_click" ? "middle" : "left";
					const count = action === "double_click" ? 2 : action === "triple_click" ? 3 : 1;
					const modifiers = parseModifiers(input.modifiers ?? input.text);
					const clickHwnd = named?.window.hwnd ?? hitWin?.hwnd;
					let pointedControl = "";
					const retryAfterUia = action === "left_click" && modifiers.length === 0 && this.hadRecentUiaClickAt(p, call.session, clickHwnd);
					if (action === "left_click" && named && modifiers.length === 0 && !retryAfterUia) {
						const semantic = named.element.role === "Edit" || named.element.editable ? "focus" : "invoke";
						if (await this.semanticAction(call, named, semantic)) {
							this.noteClick(p, void 0, "uia", {
								session: call.session,
								hwnd: named.window.hwnd,
								name: named.element.name
							});
							return { text: `${semantic === "focus" ? "Focused" : "Invoked"}${label}.` };
						}
					}
					const skipUiaAdaptive = this.backendStats.shouldSkipUiaPointClick(hitWin?.exe);
					if (action === "left_click" && !named && p && modifiers.length === 0 && s.uiaPointClick && !retryAfterUia && !skipUiaAdaptive) {
						let hit = null;
						let uncertainReason;
						const t0 = Date.now();
						try {
							hit = await h.call("ui_point_click", {
								x: p.x,
								y: p.y,
								...hitWin ? { hwnd: hitWin.hwnd } : {}
							}, 2e3);
						} catch (error) {
							uncertainReason = error instanceof Error ? error.message : String(error);
						}
						const latencyMs = Date.now() - t0;
						if (hitWin) this.backendStats.record({
							app: hitWin.exe,
							controlType: hit?.role,
							action: "click",
							backend: "uia",
							ok: hit?.ok === true,
							latencyMs
						});
						if (hit?.ok === true) {
							this.invalidateMarks();
							const repeat = this.noteClick(p, void 0, "uia", {
								session: call.session,
								...hitWin ? { hwnd: hitWin.hwnd } : {},
								...hit.name ? { name: hit.name } : {}
							});
							const repeatHint = repeat >= 3 ? ` (same spot clicked ${repeat} times — screenshot before clicking again)` : "";
							return { text: `Invoked ${hit.name ? `${hit.role || "control"} "${hit.name.slice(0, 40)}"` : hit.role || "control"}${label} in background (${hit.mechanism || "uia"}).${repeatHint}` };
						}
						if (uncertainReason !== void 0 || hit?.uncertain === true || hit !== null && typeof hit === "object" && hit.ok !== false) {
							this.invalidateMarks();
							return {
								text: `Uncertain: background semantic click${label} did not confirm whether it executed (${uncertainReason ?? hit?.reason ?? "background semantic click did not confirm completion"}). Physical click was NOT performed to avoid double-triggering; inspect the new screenshot before retrying.`,
								...call.vision ? { image: await this.screenshot() } : {},
								skipped: true
							};
						}
						if (hit?.role) {
							const name = hit.name?.replace(/\s+/g, " ").trim().slice(0, 60);
							pointedControl = ` UIA at that point before the click: ${hit.role}${name ? ` "${name}"` : ""}.`;
						}
					}
					if (named) p = await this.namedClickPoint(call, input.target, named);
					let snapNote = "";
					if (!named && p && input.coordinate && hitWin && !this.isQuiet(call.session)) {
						const label = typeof input.label === "string" ? input.label.trim() : "";
						const aimed = label ? await this.aimAtLabel(h, p, label, hitWin) : void 0;
						if (aimed) {
							p = aimed.point;
							snapNote = aimed.note;
						} else {
							const snapped = await this.snapToSmall(h, p, input.coordinate, hitWin);
							if (snapped) {
								p = snapped.point;
								snapNote = snapped.note;
							}
						}
					}
					const labelCoord = input.coordinate && !snapNote ? {
						labelX: Math.round(input.coordinate[0]),
						labelY: Math.round(input.coordinate[1])
					} : p ? await this.toModel(p).then((m) => ({
						labelX: m.x,
						labelY: m.y
					})) : {};
					const tClick = Date.now();
					const clickScope = `${call.session}#${this.turnEpochs.get(call.session) ?? 0}`;
					const clickRes = await h.call("click", {
						...p ?? {},
						...labelCoord,
						button,
						count,
						modifiers,
						scope: clickScope,
						...s.restorePointer ? { restorePointer: true } : {}
					}, CLICK_TIMEOUT_MS);
					if (targetWin) this.backendStats.record({
						app: targetWin.exe,
						controlType: named?.element.role,
						action: "click",
						backend: "physical",
						ok: true,
						latencyMs: Date.now() - tClick
					});
					const clickedAt = p ?? (typeof clickRes?.x === "number" && typeof clickRes?.y === "number" ? {
						x: clickRes.x,
						y: clickRes.y
					} : void 0);
					const repeat = this.noteClick(clickedAt, clickRes?.repeat, "physical", {
						session: call.session,
						...clickHwnd !== void 0 ? { hwnd: clickHwnd } : {}
					});
					const repeatHint = repeat >= 3 ? ` (same spot clicked ${repeat} times — screenshot before clicking again)` : "";
					const fallbackNote = retryAfterUia ? " (physical click after prior UIA invoke at same spot)" : "";
					return { text: `${action.replace("_", " ")}${label}${modifiers.length ? ` holding ${input.modifiers ?? input.text}` : ""}.${snapNote}${pointedControl}${fallbackNote}${repeatHint}` };
				}
				case "left_click_drag": {
					const from = await this.point(input.start_coordinate, "start_coordinate");
					const to = await this.point(input.coordinate);
					const fromWin = await this.checkPointer(call, from, "drag in");
					const toWin = this.settings().harnessUrl ? await this.checkPointer(call, to, "drag to") : (await this.guardNoGo(to), await this.windowAt(to).catch(() => void 0));
					const h = await this.helperFor(call, fromWin?.elevated ? fromWin : toWin, "drag in");
					const closed = fromWin ? await this.closePopupsOutside(h, fromWin, from, call.signal) : 0;
					await h.call("drag", {
						x1: from.x,
						y1: from.y,
						x2: to.x,
						y2: to.y,
						button: "left"
					});
					const note = closed > 0 ? " (an open menu or flyout was closed with Esc first, so the drag reached the page instead of only dismissing it)" : "";
					return { text: `Dragged from (${input.start_coordinate.join(", ")}) to (${input.coordinate.join(", ")}).${note}` };
				}
				case "left_mouse_down":
				case "left_mouse_up": {
					const p = input.coordinate ? await this.point(input.coordinate) : void 0;
					let win;
					if (action === "left_mouse_down") {
						await this.guardNoGo(p ?? await this.cursor());
						win = await this.windowAt(p ?? await this.cursor());
						if (win && this.overlay.isRememberedWebWindow(win)) throw new Error("Use a single drag action within the work page instead of holding the mouse button in this browser window.");
						await this.assertAllowed(call, win, "press the mouse in");
					} else win = await this.windowAt(p ?? await this.cursor()).catch(() => void 0);
					await (await this.helperFor(call, win, action === "left_mouse_down" ? "press the mouse in" : "release the mouse in")).call("button", {
						...p ?? {},
						button: "left",
						up: action === "left_mouse_up"
					});
					this.heldButton = action === "left_mouse_down";
					return { text: `Left button ${action === "left_mouse_down" ? "down" : "up"}.` };
				}
				case "scroll": {
					const { point: p } = await this.aim(input, call);
					const hitWin = await this.checkPointer(call, p, "scroll");
					const h = await this.helperFor(call, hitWin, "scroll");
					const amount = Math.max(1, Math.min(30, Math.round(input.scroll_amount ?? 3)));
					const direction = input.scroll_direction ?? "down";
					const dy = direction === "down" ? amount : direction === "up" ? -amount : 0;
					const dx = direction === "right" ? amount : direction === "left" ? -amount : 0;
					await h.call("scroll", {
						...p ?? {},
						dx,
						dy,
						modifiers: parseModifiers(input.modifiers)
					}, CLICK_TIMEOUT_MS);
					return { text: `Scrolled ${direction} ${amount}.` };
				}
				case "type": {
					const text = input.text ?? "";
					if (text === "") throw new Error("type needs text.");
					let into = "";
					if (input.target || input.coordinate) {
						const { point, label, named } = await this.aim(input, call);
						if (s.protectPasswords && named?.element.password) throw new Error(`Refused to type into password field "${named.element.name || "password"}". Circle the field for the user with show_user (wait: true) so they type it themselves, then continue.`);
						let p = point;
						const focused = named && await this.semanticAction(call, named, "focus");
						if (!focused) {
							let clickWin = named?.window;
							if (named) p = await this.namedClickPoint(call, input.target, named);
							else clickWin = await this.checkPointer(call, p, "click");
							await (await this.helperFor(call, clickWin, "click")).call("click", {
								...p ?? {},
								button: "left",
								count: 1,
								modifiers: []
							}, CLICK_TIMEOUT_MS);
						}
						await setTimeout$1(120, void 0, { signal: call.signal });
						if (named) await this.checkNamed(call, named.window);
						into = ` (${focused ? "focused" : "clicked"}${label} first)`;
					}
					const kbWin = await this.checkKeyboard(call, "type into");
					const h = await this.helperFor(call, kbWin, "type into");
					if (s.protectPasswords) {
						const pwd = await h.call("password_focus", {}, 1500).catch(() => null);
						if (pwd?.password) throw new Error(`Refused to type into a password input${pwd.name ? ` ("${pwd.name.slice(0, 40)}")` : ""}. Circle the field for the user with show_user (wait: true) so they type it themselves, then continue.`);
					}
					if (input.replace === true) {
						await this.sendKeys(call, parseKeys("ctrl+a"));
						await setTimeout$1(50, void 0, { signal: call.signal });
					}
					const entered = `${await this.enterText(text, call, h)}${input.replace === true ? " (replaced existing text)" : ""}${into}`;
					const check = await this.readBackTyped(text, h);
					return {
						text: `${entered}${check.note}`,
						verification: check.verification
					};
				}
				case "key": {
					const combos = parseKeys(input.text ?? "");
					await this.sendKeys(call, combos);
					return { text: `Pressed ${input.text}.` };
				}
				case "hold_key": {
					const combos = parseKeys(input.text ?? "");
					const seconds = Math.min(10, Math.max(.05, input.duration ?? .5));
					await this.sendKeys(call, combos, Math.round(seconds * 1e3));
					return { text: `Held ${input.text} for ${seconds}s.` };
				}
				case "ui_action": {
					if (typeof input.target !== "string" || input.target.trim() === "") throw new Error("ui_action requires target (e.g. \"checkbox:自动保存\", \"id:AutoSave\", or \"#2\").");
					const op = input.operation ?? "invoke";
					const { window, element, point } = await this.locate(input.target, call.signal);
					await this.checkNamedPoint(call, point, window, element);
					if (!element.runtimeId) throw new Error(`Control "${element.name}" has no UIA runtimeId for ui_action "${op}". Use coordinate or left_click instead.`);
					if (op === "set_value" && this.settings().protectPasswords && element.password) throw new Error(`Refused to set value on password field "${element.name.slice(0, 40)}". Circle the field for the user with show_user (wait: true) so they type it themselves, then continue.`);
					const h = await this.helperFor(call, window, op);
					const desiredChecked = input.checked !== false;
					const desiredValue = input.value ?? input.text ?? "";
					const res = await h.call("act", {
						hwnd: window.hwnd,
						pid: window.pid,
						...point,
						runtimeId: element.runtimeId,
						action: op,
						...op === "set_checked" ? { checked: desiredChecked } : {},
						...op === "set_value" ? { value: desiredValue } : {}
					}, 4e3);
					if (res?.performed !== true) throw new Error(`UI Automation could not perform "${op}" on ${element.role} "${element.name.slice(0, 50)}" (control may not support this pattern).`);
					const desc = `${element.role} "${element.name.slice(0, 50)}"`;
					const verified = res.verified === true;
					if (op === "set_checked") {
						const actualState = res.toggleState ?? (res.checked === true ? "On" : res.checked === false ? "Off" : desiredChecked ? "On" : "Off");
						const suffix = res.verified === false ? ` (unverified: actual state is ${actualState})` : "";
						return {
							text: `${res.changed === false ? "Already" : "Set"} ${desiredChecked ? "checked" : "unchecked"} on ${desc}.${suffix}`,
							verified
						};
					}
					if (op === "expand" || op === "collapse") {
						const suffix = res.verified === false ? ` (unverified: actual state is ${res.state ?? "unknown"})` : "";
						return {
							text: `${res.changed === false ? "Already " : ""}${op === "expand" ? "Expanded" : "Collapsed"} ${desc}.${suffix}`,
							verified
						};
					}
					if (op === "select") {
						const suffix = res.verified === false ? " (unverified: control did not report IsSelected=true)" : "";
						return {
							text: `${res.changed === false ? "Already selected" : "Selected"} ${desc}.${suffix}`,
							verified
						};
					}
					if (op === "set_value") {
						const suffix = res.verified === false ? ` (unverified: read back ${res.actualLength ?? 0} chars)` : "";
						return {
							text: `Set value (${desiredValue.length} chars) on ${desc} via UIA ValuePattern.${suffix}`,
							verified
						};
					}
					return {
						text: `${op === "focus" ? "Focused" : "Invoked"} ${desc}.`,
						...op === "focus" ? { verified: true } : {}
					};
				}
				default: throw new Error(`Unknown action: ${String(action)}`);
			}
		} finally {
			if (INPUT.has(action)) this.invalidateMarks();
		}
	}
	/**
	* Enter text the way the settings ask. Long text is pasted (literally: typing
	* Markdown key by key trips editors' auto-formatting); in stream mode block
	* by block so the user watches it appear. Between pieces the user can pause
	* (Esc / typing); if another window comes to the front meanwhile, stop.
	*/
	async enterText(text, call, helper = this.helper) {
		const s = this.settings();
		const mode = s.typingMode;
		const quiet = this.isQuiet(call.session);
		const preview = text.length > 18 ? `“${text.slice(0, 18)}…”` : `“${text}”`;
		this.overlay.beginTyping?.(preview);
		try {
			if ((mode === "paste" || quiet && mode !== "type") && text.length > PASTE_OVER) {
				await helper.call("paste", {
					text,
					restore: true
				});
				return `Typed ${text.length} characters (pasted).`;
			}
			if (mode === "stream" && text.length > PASTE_OVER) {
				const blocks = splitBlocks(text);
				await helper.call("clipboard_hold");
				try {
					await this.pieces(blocks, call, async (block, i) => {
						this.overlay.beginTyping?.(`${i + 1}/${blocks.length} 段 · ${preview}`);
						await this.overlay.status(`输入中 ${i + 1}/${blocks.length}`);
						await helper.call("paste", {
							text: block,
							restore: false,
							waitMs: 220
						});
					});
				} finally {
					await helper.call("clipboard_release").catch(() => {});
				}
				return `Typed ${text.length} characters (streamed in ${blocks.length} blocks).`;
			}
			const delay = mode === "paste" || quiet && mode !== "type" ? 0 : s.workMode === "collab" ? 18 : CHAR_DELAY_MS;
			const parts = typingPieces(text);
			let done = 0;
			const total = Array.from(text).length;
			await this.pieces(parts, call, async (part) => {
				if (parts.length > 1) this.overlay.beginTyping?.(`${done}/${total} 字 · ${preview}`);
				await helper.call("type", {
					text: part,
					charDelay: delay
				}, 12e4);
				done += Array.from(part).length;
			});
			return `Typed ${text.length} characters.`;
		} finally {
			this.overlay.endTyping?.();
		}
	}
	/** Run `step` per piece; between pieces yield to the user and make sure the target window is still in front. */
	async pieces(items, call, step) {
		const target = await this.foreground().catch(() => void 0);
		let done = 0;
		for (const [index, item] of items.entries()) {
			if (call.signal.aborted) throw new Error("Cancelled.");
			if (index > 0 && await this.overlay.yieldToUser(call.signal, this.settings().pauseOnUserInput)) {
				const now = await this.foreground().catch(() => void 0);
				if (target && now && now.hwnd !== target.hwnd) throw new Error(`Stopped after ${done} of ${items.join("").length} characters: the user paused and ${now.exe} is now in front. Check the screen and continue from where the text stops.`);
			}
			if (index > 0 && target && this.overlay.isRememberedWebWindow(target)) await this.checkKeyboard(call, "type into");
			await step(item, index);
			done += item.length;
		}
	}
	/** Release a mouse button left down by an aborted run. */
	async releaseHeld() {
		if (!this.heldButton) return;
		this.heldButton = false;
		await this.helper.call("button", {
			button: "left",
			up: true
		}).catch(() => {});
	}
	/**
	* After a mutating action: wait for the screen to settle, then capture
	* (vision models only). A wait already waited, so it is captured at once:
	* "wait, then look" should be one step, not two.
	*/
	async after(inputs, call, detail, forceScreenshot = false) {
		if (!this.settings().autoScreenshot && !forceScreenshot || !call.vision) return void 0;
		const mutating = inputs.some((input) => MUTATING.has(input.action));
		if (!forceScreenshot && !mutating && !inputs.some((input) => input.action === "wait")) return void 0;
		const t0 = Date.now();
		if (mutating) await this.settle(call.signal);
		const settleMs = Date.now() - t0;
		const t1 = Date.now();
		const shot = await this.freshShot(detail ?? inputs.at(-1)?.detail);
		const shotMs = Date.now() - t1;
		if (shot === "unchanged" && inputs.length === 1 && inputs[0].action === "left_click") this.backendStats.markLastNoEffect();
		this.phaseSamples.push({
			settleMs,
			shotMs
		});
		if (this.phaseSamples.length > 40) this.phaseSamples.shift();
		return shot;
	}
	/** Bring a window forward and verify it is the foreground window. */
	async focus(win, call) {
		return (call ? await this.helperFor(call, win, "focus", false) : this.helper).call("focus", { hwnd: win.hwnd });
	}
	/** Window rectangle in screenshot coordinates, for listings. */
	async windowBox(win) {
		const a = await this.toModel({
			x: win.x,
			y: win.y
		});
		const b = await this.toModel({
			x: win.x + win.width,
			y: win.y + win.height
		});
		return `(${a.x}, ${a.y})-(${b.x}, ${b.y})${a.offscreen && b.offscreen ? " other display" : ""}`;
	}
	/**
	* The user's marks as the model should see them: a fresh full screenshot of
	* the current display with the strokes painted in (it becomes the model's
	* latest view), each stroke's box in its coordinates, and the text inside.
	*/
	async sketchView(strokes, noGo = []) {
		await this.refreshDisplays();
		const display = await this.display();
		const budget = this.shotBudget("high");
		const size = screenshotSize(display, budget);
		const shot = await this.capture(display, size, {
			mark: true,
			slot: "full",
			quality: budget.jpegQuality,
			ink: strokes,
			...noGo.length > 0 ? { inkNoGo: noGo } : {}
		});
		this.lastShot = {
			displayKey: displayKey(display),
			size: {
				width: shot.width,
				height: shot.height
			}
		};
		this.invalidateMarks();
		await this.remember();
		const marks = strokes.map((flat) => {
			const b = strokeBounds(flat);
			const dot = b.width < 12 && b.height < 12;
			const center = {
				x: b.x + b.width / 2,
				y: b.y + b.height / 2
			};
			const pad = dot ? Math.round(60 * display.dpi / 96) : 4;
			const rect = {
				x: Math.round(b.x - pad),
				y: Math.round(b.y - pad),
				width: Math.round(b.width + 2 * pad),
				height: Math.round(b.height + 2 * pad)
			};
			return {
				b,
				dot,
				center,
				rect,
				readable: contains$1(display, center) && rect.width >= 8 && rect.height >= 8
			};
		});
		const texts = await this.readMarks(marks.map((m) => m.readable ? m.rect : void 0), display);
		return {
			shot,
			circles: marks.map((m, i) => {
				const a = toScreenshot({
					x: m.b.x,
					y: m.b.y
				}, display, shot);
				const z = toScreenshot({
					x: m.b.x + m.b.width,
					y: m.b.y + m.b.height
				}, display, shot);
				return {
					box: [
						a.x,
						a.y,
						z.x,
						z.y
					],
					dot: m.dot,
					offscreen: !contains$1(display, m.center),
					text: (texts[i] ?? "").slice(0, 300)
				};
			})
		};
	}
	/**
	* The text inside each rectangle. One or two marks: OCR each. More: one OCR
	* over the area they span, its lines handed out by position (one pass instead
	* of up to 12, and every mark reads the same moment of the screen).
	*/
	async readMarks(rects, display) {
		const tidy = (text) => (text ?? "").replace(/\s+/g, " ").trim();
		const wanted = rects.filter((r) => r !== void 0);
		if (wanted.length <= 2) {
			const out = [];
			for (const rect of rects) {
				if (!rect) {
					out.push("");
					continue;
				}
				const ocr = await this.helper.call("ocr", rect, 8e3).catch(() => void 0);
				out.push(tidy(ocr?.text));
			}
			return out;
		}
		const x1 = Math.max(display.x, Math.min(...wanted.map((r) => r.x)));
		const y1 = Math.max(display.y, Math.min(...wanted.map((r) => r.y)));
		const x2 = Math.min(display.x + display.width, Math.max(...wanted.map((r) => r.x + r.width)));
		const y2 = Math.min(display.y + display.height, Math.max(...wanted.map((r) => r.y + r.height)));
		const lines = (await this.helper.call("ocr", {
			x: x1,
			y: y1,
			width: x2 - x1,
			height: y2 - y1
		}, 12e3).catch(() => void 0))?.lines ?? [];
		return rects.map((rect) => rect ? tidy(ocrTextIn(lines, rect)) : "");
	}
	/**
	* The physical rectangle `show_user` should circle: a named control, a
	* screenshot region, or a spot around a coordinate.
	*/
	async calloutRect(input, signal) {
		const display = await this.display();
		if (typeof input.target === "string" && input.target.trim() !== "") {
			const e = (await this.locate(input.target, signal)).element;
			return {
				x: e.x,
				y: e.y,
				width: e.width,
				height: e.height,
				label: e.password ? "密码框" : e.name ? `「${e.name.slice(0, 16)}」` : input.target
			};
		}
		if (Array.isArray(input.region)) return {
			...regionToPhysical(input.region, display, this.coordSize(display)),
			label: "圈出的区域"
		};
		if (Array.isArray(input.coordinate)) {
			const p = await this.point(input.coordinate);
			const half = Math.round(36 * display.dpi / 96);
			return {
				x: p.x - half,
				y: p.y - Math.round(half * .6),
				width: half * 2,
				height: Math.round(half * 1.2),
				label: "这里"
			};
		}
		throw new Error("show_user needs target, region or coordinate: what to circle for the user.");
	}
};
//#endregion
//#region lib/types/diagnostics.js
/**
* Sanitized diagnostic report for troubleshooting and bug reports.
* Records only tool names, action kinds, durations and short error messages —
* never typed text, clipboard contents, window text, or screenshot images.
*/
const MAX_CALLS = 30;
var DiagnosticsLog = class {
	calls = [];
	record(entry) {
		const item = {
			at: entry.at ?? (/* @__PURE__ */ new Date()).toISOString(),
			tool: entry.tool,
			...entry.action ? { action: entry.action } : {},
			durationMs: Math.max(0, Math.round(entry.durationMs)),
			ok: entry.ok,
			...entry.error ? { error: sanitizeError(entry.error) } : {}
		};
		this.calls.push(item);
		if (this.calls.length > MAX_CALLS) this.calls.shift();
	}
	recent() {
		return [...this.calls];
	}
};
/** Extract a safe short action summary from tool arguments without leaking typed/clipboard text. */
function summarizeToolAction(tool, rawArgs) {
	if (!rawArgs || typeof rawArgs !== "object") return void 0;
	const args = rawArgs;
	if (tool === "computer") {
		const act = typeof args.action === "string" ? args.action : void 0;
		if (!act) return void 0;
		const detail = typeof args.detail === "string" ? ` detail=${args.detail}` : "";
		const force = args.force === true ? " force=true" : "";
		return `${act}${act === "type" && typeof args.text === "string" ? ` len=${args.text.length}` : ""}${detail}${force}`;
	}
	if (tool === "computer_batch") {
		const finish = typeof args.finish === "string" ? ` finish=${args.finish}` : "";
		if (typeof args.macro === "string" && args.macro.trim() !== "") return `macro${finish}`;
		if (Array.isArray(args.actions)) return `batch(${args.actions.length})${finish}`;
	}
	if (tool === "windows" || tool === "clipboard" || tool === "app_skill") return typeof args.action === "string" ? args.action : void 0;
	if (tool === "ui_elements") return args.marks === true ? "marks" : args.cdp === true ? "cdp" : args.ocr === true ? "ocr" : args.text === true ? "text" : "elements";
	if (tool === "open_application") return typeof args.name === "string" && /^https?:\/\//i.test(args.name.trim()) ? "url" : "app";
}
function sanitizeError(raw) {
	return raw.replace(/[\r\n]+/g, " ").trim().slice(0, 200);
}
function buildDiagnosticSnapshot(options) {
	const s = options.settings;
	const compact = compactLimits({
		maxLongEdge: s.maxLongEdge,
		maxPixels: s.maxPixels,
		jpegQuality: s.jpegQuality
	});
	return {
		generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
		pluginVersion: options.pluginVersion,
		nodeVersion: process.version,
		os: `${platform()} ${release()} (${arch()})`,
		helper: {
			status: options.helperStatus,
			nativeAvailable: options.nativeAvailable,
			...options.helperError ? { error: sanitizeError(options.helperError) } : {}
		},
		displays: options.displays.map((d, index) => ({
			index,
			primary: d.primary,
			width: d.width,
			height: d.height,
			dpi: d.dpi,
			shot: describeScreenshotSize(d, {
				maxLongEdge: s.maxLongEdge,
				maxPixels: s.maxPixels
			}),
			compactShot: describeScreenshotSize(d, compact)
		})),
		settings: {
			accessMode: s.accessMode,
			sessionMode: s.sessionMode,
			defaultSessionEnabled: s.defaultSessionEnabled,
			overlay: s.overlay,
			hostWindow: s.hostWindow,
			petSize: s.petSize,
			cardOpacity: s.cardOpacity,
			typingMode: s.typingMode,
			quickSteps: s.quickSteps,
			autoScreenshot: s.autoScreenshot,
			autoScreenshotDetail: s.autoScreenshotDetail,
			settleMs: s.settleMs,
			maxLongEdge: s.maxLongEdge,
			maxPixels: s.maxPixels,
			jpegQuality: s.jpegQuality,
			pauseOnUserInput: s.pauseOnUserInput,
			reportUserActions: s.reportUserActions,
			userIdleMs: s.userIdleMs,
			nativeHelper: s.nativeHelper,
			uiaPointClick: s.uiaPointClick,
			restorePointer: s.restorePointer,
			protectPasswords: s.protectPasswords,
			windowChangeGuard: s.windowChangeGuard,
			cdpEnabled: s.cdpEnabled,
			cdpPort: s.cdpPort,
			blockedAppsCount: s.blockedApps.length,
			hasCustomHarnessUrl: Boolean(s.harnessUrl)
		},
		recentCalls: options.recentCalls,
		...options.phaseTiming ? { phaseTiming: options.phaseTiming } : {},
		...options.backendStats && options.backendStats.length > 0 ? { backendStats: options.backendStats } : {}
	};
}
function formatDiagnosticText(snap) {
	return [
		"=== @copylee/dsh-computer-use Diagnostic Report (sanitized) ===",
		`Generated: ${snap.generatedAt}`,
		`Plugin: ${snap.pluginVersion} | Node: ${snap.nodeVersion} | OS: ${snap.os}`,
		`Helper: ${snap.helper.status} | Native koffi available: ${snap.helper.nativeAvailable}${snap.helper.error ? ` | Error: ${snap.helper.error}` : ""}`,
		...snap.phaseTiming && snap.phaseTiming.samples > 0 ? [`Phase timing (${snap.phaseTiming.samples} samples): avg settle=${snap.phaseTiming.avgSettleMs}ms | avg screenshot=${snap.phaseTiming.avgShotMs}ms`] : [],
		"",
		"--- Displays ---",
		...snap.displays.length === 0 ? ["(none)"] : snap.displays.map((d) => `#${d.index}${d.primary ? " (primary)" : ""}: ${d.width}x${d.height} @ ${Math.round(d.dpi / 96 * 100)}% DPI | shot=${d.shot.width}x${d.shot.height} (${d.shot.megapixels}MP, ${d.shot.limitedBy}) | compact=${d.compactShot.width}x${d.compactShot.height}`),
		"",
		"--- Settings ---",
		JSON.stringify(snap.settings, null, 2),
		"",
		`--- Recent Tool Calls (${snap.recentCalls.length}) ---`,
		...snap.recentCalls.length === 0 ? ["(none)"] : snap.recentCalls.map((c) => `${c.at} | ${c.tool}${c.action ? `:${c.action}` : ""} | ${c.ok ? "OK" : "ERR"} | ${c.durationMs}ms${c.error ? ` | ${c.error}` : ""}`),
		...snap.backendStats && snap.backendStats.length > 0 ? [
			"",
			`--- Adaptive Backend Stats (${snap.backendStats.length} apps) ---`,
			...snap.backendStats.flatMap((a) => [`${a.app}: click=${a.recommendedClick} | bg=${a.recommendedBgClick}`, ...a.buckets.slice(0, 6).map((b) => `  ${b.action}/${b.backend} (${b.controlType}): n=${b.attempts} eff=${Math.round(b.effectiveRate * 100)}% avg=${b.avgLatencyMs}ms${b.fgFlashes > 0 ? ` flash=${b.fgFlashes} (${b.avgFgAwayMs}ms)` : ""}`)])
		] : [],
		""
	].join("\n");
}
//#endregion
//#region lib/types/helper-client.js
/**
* Builds and drives the Windows helper (helper/*.cs): compiled once
* with the in-box .NET Framework csc.exe into a per-source-hash cache folder,
* then kept running and spoken to as JSON lines over stdio.
*/
const REFERENCES = [
	"System.dll",
	"System.Core.dll",
	"Microsoft.CSharp.dll",
	"System.Drawing.dll",
	"System.Windows.Forms.dll",
	"System.Web.Extensions.dll",
	"UIAutomationClient.dll",
	"UIAutomationTypes.dll",
	"WindowsBase.dll"
];
/** A file in helper/ at the package root: one level up from lib/ or src/, two from lib/types/. */
function helperAssetPath(name) {
	const candidates = [`../helper/${name}`, `../../helper/${name}`].map((rel) => fileURLToPath(new URL(rel, import.meta.url)));
	return candidates.find((path) => existsSync(path)) ?? candidates[0];
}
function helperSourcePath() {
	return helperAssetPath("Program.cs");
}
/** All modular C# 5 source files under `helper/` compiled together into `cu-helper.exe`. */
function helperSourceFiles() {
	const dir = dirname(helperSourcePath());
	if (!existsSync(dir)) return [helperSourcePath()];
	const files = readdirSync(dir).filter((name) => name.endsWith(".cs")).sort((a, b) => a.localeCompare(b)).map((name) => join(dir, name));
	return files.length > 0 ? files : [helperSourcePath()];
}
function frameworkDir() {
	const windir = process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows";
	for (const arch of ["Framework64", "Framework"]) {
		const dir = join(windir, "Microsoft.NET", arch, "v4.0.30319");
		if (existsSync(join(dir, "csc.exe"))) return dir;
	}
	throw new Error("The .NET Framework 4 C# compiler (csc.exe) was not found. It ships with Windows 10/11; enable \".NET Framework 4.8\" in Windows Features.");
}
function cacheRoot() {
	return join(process.env.LOCALAPPDATA ?? tmpdir(), "dsh-computer-use");
}
let building;
/** Compile the helper if this source set has no cached exe yet; returns the exe path. */
async function ensureHelperExe(sources = helperSourceFiles()) {
	const files = Array.isArray(sources) ? [...sources] : [sources];
	building ??= (async () => {
		const hasher = createHash("sha256");
		for (const file of files) hasher.update(basename(file)).update("\0").update(await readFile(file)).update("\0");
		const hash = hasher.digest("hex").slice(0, 12);
		const dir = join(cacheRoot(), `helper-${hash}`);
		const exe = join(dir, "cu-helper.exe");
		if (existsSync(exe)) return exe;
		await mkdir(dir, { recursive: true });
		const fw = frameworkDir();
		const temp = join(dir, `build-${process.pid}-${Date.now()}.exe`);
		const args = [
			"-nologo",
			"-optimize+",
			"-target:exe",
			`-out:${temp}`,
			`-lib:${join(fw, "WPF")}`,
			...REFERENCES.map((ref) => `-r:${ref}`),
			...files
		];
		await new Promise((resolve, reject) => {
			execFile(join(fw, "csc.exe"), args, {
				windowsHide: true,
				timeout: 12e4
			}, (error, stdout) => {
				if (error) reject(/* @__PURE__ */ new Error(`Compiling the computer-use helper failed: ${String(stdout).trim() || error.message}`));
				else resolve();
			});
		});
		try {
			await rename(temp, exe);
		} catch (error) {
			await rm(temp, { force: true });
			if (!existsSync(exe)) throw error;
		}
		return exe;
	})();
	try {
		return await building;
	} catch (error) {
		building = void 0;
		throw error;
	}
}
let lagProbe;
var HelperClient = class HelperClient {
	log;
	child;
	starting;
	pending = /* @__PURE__ */ new Map();
	listeners = /* @__PURE__ */ new Set();
	cardChildren = /* @__PURE__ */ new WeakSet();
	nextId = 0;
	disposed = false;
	/** The helper's last "still running" report: which command, and where it was. */
	slow;
	constructor(log = () => {}) {
		this.log = log;
	}
	onEvent(listener) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
	async call(cmd, args = {}, timeoutMs = 2e4) {
		const trace = process.env.DSH_CU_TRACE;
		if (!trace) return this.send(cmd, args, timeoutMs);
		if (!lagProbe) {
			let last = Date.now();
			lagProbe = setInterval(() => {
				const now = Date.now();
				if (now - last > 120) try {
					appendFileSync(trace, `${last} LAG ${now - last - 50} -\n`);
				} catch {}
				last = now;
			}, 50);
			lagProbe.unref();
		}
		const t0 = Date.now();
		const done = (ok) => {
			try {
				appendFileSync(trace, `${t0} ${cmd} ${Date.now() - t0} ${ok}\n`);
			} catch {}
		};
		return this.send(cmd, args, timeoutMs).then((v) => {
			done("ok");
			return v;
		}, (e) => {
			done("err");
			throw e;
		});
	}
	async send(cmd, args, timeoutMs) {
		if (this.disposed) throw new Error("computer-use helper is shut down");
		const child = await this.ensure();
		if (this.disposed) throw new Error("computer-use helper is shut down");
		const id = ++this.nextId;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				const stuck = this.slow?.cmd === cmd && this.slow.phase ? ` (stuck at ${this.slow.phase})` : "";
				reject(/* @__PURE__ */ new Error(`computer-use helper timed out on "${cmd}"${stuck}`));
				this.kill();
			}, timeoutMs);
			this.pending.set(id, {
				resolve,
				reject,
				timer,
				child
			});
			if (cmd === "window_card" || cmd === "window_cmd" && args.op === "minimize" && args.mode === "minimize" && typeof args.cycle === "string" && args.cycle.length > 0) this.cardChildren.add(child);
			child.stdin.write(`${JSON.stringify({
				...args,
				id,
				cmd
			})}\n`);
		});
	}
	dispose() {
		this.disposed = true;
		this.kill();
	}
	kill() {
		const child = this.child;
		this.child = void 0;
		this.starting = void 0;
		if (child && child.exitCode === null) {
			try {
				child.stdin.end();
			} catch {}
			setTimeout(() => {
				if (child.exitCode === null) child.kill();
			}, 800).unref();
		}
	}
	ensure() {
		if (this.child && this.child.exitCode === null) return Promise.resolve(this.child);
		this.starting ??= this.start().catch((error) => {
			this.starting = void 0;
			throw error;
		});
		return this.starting;
	}
	async start() {
		return this.launch(await ensureHelperExe(), []);
	}
	async launch(command, args) {
		const child = spawn(command, args, {
			stdio: [
				"pipe",
				"pipe",
				"pipe"
			],
			windowsHide: true
		});
		let buffer = "";
		let ready;
		const readyPromise = new Promise((resolve, reject) => {
			ready = resolve;
			child.once("error", reject);
			setTimeout(() => reject(/* @__PURE__ */ new Error("computer-use helper did not start")), 15e3).unref();
		});
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk) => {
			buffer += chunk;
			let index;
			while ((index = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, index).trim();
				buffer = buffer.slice(index + 1);
				if (line) this.handle(line, () => ready?.());
			}
		});
		child.stderr.setEncoding("utf8");
		child.stderr.on("data", (chunk) => this.log(`helper stderr: ${chunk.trim()}`));
		child.on("exit", (code) => {
			if (this.child === child) {
				this.child = void 0;
				this.starting = void 0;
			}
			for (const [id, entry] of this.pending) {
				if (entry.child !== child) continue;
				clearTimeout(entry.timer);
				entry.reject(/* @__PURE__ */ new Error(`computer-use helper exited (code ${String(code)})`));
				this.pending.delete(id);
			}
			const hadCard = this.cardChildren.delete(child);
			if (!this.disposed) {
				const reason = code === null ? "killed" : String(code);
				for (const listener of this.listeners) try {
					listener({
						event: "helper_exit",
						reason
					});
				} catch {}
			}
			if (hadCard && (!this.disposed || code !== 0)) {
				const recovery = this.disposed ? new HelperClient(this.log) : this;
				recovery.call("window_recover").catch((error) => {
					if (!recovery.disposed) this.log(`recover host window: ${String(error)}`);
				}).finally(() => {
					if (recovery !== this) recovery.dispose();
				});
			}
		});
		await readyPromise;
		this.child = child;
		if (this.disposed) {
			this.kill();
			throw new Error("computer-use helper is shut down");
		}
		return child;
	}
	handle(line, onReady) {
		let message;
		try {
			message = JSON.parse(line);
		} catch {
			this.log(`helper sent a non-JSON line: ${line.slice(0, 200)}`);
			return;
		}
		if (typeof message.event === "string") {
			if (message.event === "ready") {
				onReady();
				return;
			}
			if (message.event === "slow_command" && message.data) {
				const phase = typeof message.data.phase === "string" ? message.data.phase : "";
				this.slow = {
					cmd: String(message.data.cmd ?? ""),
					phase
				};
				this.log(`helper command "${this.slow.cmd}" still running after ${String(message.data.ms)} ms${phase ? ` (at ${phase})` : ""}`);
				const trace = process.env.DSH_CU_TRACE;
				if (trace) try {
					appendFileSync(trace, `${Date.now()} SLOW ${this.slow.cmd} ${phase || "-"}\n`);
				} catch {}
			}
			for (const listener of this.listeners) try {
				listener({
					event: message.event,
					...message.reason === void 0 ? {} : { reason: message.reason },
					...message.data !== void 0 && message.data !== null && typeof message.data === "object" ? { data: message.data } : {}
				});
			} catch {}
			return;
		}
		if (typeof message.id !== "number") return;
		this.slow = void 0;
		const entry = this.pending.get(message.id);
		if (!entry) return;
		this.pending.delete(message.id);
		clearTimeout(entry.timer);
		if (message.ok) entry.resolve(message.result ?? null);
		else entry.reject(new Error(message.error ?? "helper error"));
	}
};
//#endregion
//#region lib/types/elevated-helper.js
/**
* On-demand elevated (UAC) helper client: only started when the non-elevated
* plugin encounters an administrator window blocked by Windows UIPI.
*
* The plugin owns the named pipe server and creates a one-time 32-byte secret
* file; the ordinary helper launches `cu-helper.exe --elevated <pipe> <key>`
* through Windows UAC (`runas`). After mutual HMAC-SHA256 authentication, the
* elevated helper speaks the same JSON-lines protocol as HelperClient and exits
* automatically as soon as the pipe closes.
*/
function hmacHex(secret, text) {
	return createHmac("sha256", secret).update(text).digest("hex");
}
function sameHex(a, b) {
	if (a.length !== b.length || a.length === 0) return false;
	return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}
var ElevatedHelperClient = class {
	baseHelper;
	log;
	options;
	socket;
	connecting;
	pending = /* @__PURE__ */ new Map();
	listeners = /* @__PURE__ */ new Set();
	declinedSessions = /* @__PURE__ */ new Set();
	nextId = 0;
	disposed = false;
	proxy = {
		call: (cmd, args = {}, timeoutMs = 2e4) => this.send(cmd, args, timeoutMs),
		onEvent: (listener) => {
			this.listeners.add(listener);
			return () => {
				this.listeners.delete(listener);
			};
		},
		dispose: () => this.dispose()
	};
	constructor(baseHelper, log = () => {}, options = {}) {
		this.baseHelper = baseHelper;
		this.log = log;
		this.options = options;
	}
	get active() {
		return Boolean(this.socket && !this.socket.destroyed && !this.disposed);
	}
	async ensure(session, target, verb) {
		if (this.disposed) throw new Error("elevated computer-use helper is shut down");
		if (this.active) return this.proxy;
		if (this.declinedSessions.has(session)) throw new Error(`Cannot ${verb} ${target}: administrator elevation (UAC) was declined for this session. Hand this step to the user with show_user, or run DeepSeek Harness as administrator.`);
		this.connecting ??= this.connect(session, target, verb).finally(() => {
			this.connecting = void 0;
		});
		return this.connecting;
	}
	dispose() {
		this.disposed = true;
		const sock = this.socket;
		this.socket = void 0;
		if (sock && !sock.destroyed) sock.destroy();
		for (const [id, entry] of this.pending) {
			clearTimeout(entry.timer);
			entry.reject(/* @__PURE__ */ new Error("elevated computer-use helper shut down"));
			this.pending.delete(id);
		}
	}
	async connect(session, target, verb) {
		const keyDir = this.options.keyDir ?? join(process.env.LOCALAPPDATA ?? tmpdir(), "dsh-computer-use");
		await mkdir(keyDir, { recursive: true });
		const pipeName = `dsh-cu-elev-${process.pid}-${randomBytes(6).toString("hex")}`;
		const pipePath = `\\\\.\\pipe\\${pipeName}`;
		const secret = randomBytes(32);
		const keyFile = join(keyDir, `elev-${randomBytes(8).toString("hex")}.key`);
		await writeFile(keyFile, secret.toString("hex"), {
			encoding: "utf8",
			mode: 384
		});
		let server;
		const timeoutMs = this.options.connectTimeoutMs ?? 2e4;
		let connectedTimer;
		try {
			let resolveReady;
			let rejectReady;
			const readyPromise = new Promise((resolve, reject) => {
				resolveReady = resolve;
				rejectReady = reject;
			});
			let authenticatedSocket;
			server = createServer((socket) => {
				if (authenticatedSocket || this.disposed) {
					socket.destroy();
					return;
				}
				const serverNonce = randomBytes(16).toString("hex");
				let buffer = "";
				let stage = "hello";
				socket.setEncoding("utf8");
				socket.write(`${JSON.stringify({
					type: "challenge",
					nonce: serverNonce
				})}\n`);
				const onLine = (line) => {
					let msg;
					try {
						msg = JSON.parse(line);
					} catch {
						socket.destroy();
						return;
					}
					if (stage === "hello") {
						const mac = typeof msg.mac === "string" ? msg.mac : "";
						const clientNonce = typeof msg.nonce === "string" ? msg.nonce : "";
						if (msg.type !== "hello" || !clientNonce || !sameHex(mac, hmacHex(secret, serverNonce))) {
							socket.destroy();
							return;
						}
						authenticatedSocket = socket;
						stage = "ready";
						server?.close();
						socket.write(`${JSON.stringify({
							type: "welcome",
							mac: hmacHex(secret, clientNonce)
						})}\n`);
						return;
					}
					if (stage === "ready") {
						if (msg.event === "ready") {
							stage = "open";
							resolveReady(socket);
							return;
						}
					}
					this.handleMessage(msg);
				};
				socket.on("data", (chunk) => {
					buffer += chunk;
					let idx;
					while ((idx = buffer.indexOf("\n")) >= 0) {
						const line = buffer.slice(0, idx).trim();
						buffer = buffer.slice(idx + 1);
						if (line) onLine(line);
					}
				});
				socket.on("error", () => {
					if (authenticatedSocket === socket && stage !== "open") rejectReady(/* @__PURE__ */ new Error("elevated helper pipe error during startup"));
				});
				socket.on("close", () => {
					if (authenticatedSocket === socket && stage !== "open") rejectReady(/* @__PURE__ */ new Error("elevated helper disconnected before ready"));
					if (this.socket === socket) {
						this.socket = void 0;
						for (const [id, entry] of this.pending) {
							clearTimeout(entry.timer);
							entry.reject(/* @__PURE__ */ new Error("elevated computer-use helper disconnected"));
							this.pending.delete(id);
						}
					}
				});
			});
			await new Promise((resolve, reject) => {
				server.once("error", reject);
				server.listen(pipePath, () => {
					server.off("error", reject);
					resolve();
				});
			});
			let launched;
			if (this.options.launch) launched = await this.options.launch(pipeName, keyFile);
			else {
				const exe = await ensureHelperExe();
				launched = await this.baseHelper.call("elevate_launch", {
					pipe: pipeName,
					keyFile,
					exe
				}, 6e4);
			}
			if (launched?.cancelled) {
				this.declinedSessions.add(session);
				throw new Error(`Cannot ${verb} ${target}: administrator elevation (UAC) was cancelled by the user. Hand this step to the user with show_user, or run DeepSeek Harness as administrator.`);
			}
			if (!launched?.started) throw new Error(`Failed to launch elevated helper for ${target}.`);
			const socket = await Promise.race([readyPromise, new Promise((_, reject) => {
				connectedTimer = setTimeout(() => reject(/* @__PURE__ */ new Error("elevated computer-use helper timed out waiting to connect")), timeoutMs);
				connectedTimer.unref?.();
			})]);
			if (this.disposed) {
				socket.destroy();
				throw new Error("elevated computer-use helper is shut down");
			}
			this.socket = socket;
			this.log(`computer-use: elevated helper connected (${pipeName})`);
			return this.proxy;
		} catch (error) {
			server?.close();
			throw error;
		} finally {
			if (connectedTimer) clearTimeout(connectedTimer);
			rm(keyFile, { force: true }).catch(() => {});
		}
	}
	send(cmd, args, timeoutMs) {
		const socket = this.socket;
		if (this.disposed || !socket || socket.destroyed) return Promise.reject(/* @__PURE__ */ new Error("elevated computer-use helper is not connected"));
		const id = ++this.nextId;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(/* @__PURE__ */ new Error(`elevated computer-use helper timed out on "${cmd}"`));
				if (this.socket === socket) {
					this.socket = void 0;
					socket.destroy();
				}
			}, timeoutMs);
			this.pending.set(id, {
				resolve,
				reject,
				timer
			});
			socket.write(`${JSON.stringify({
				...args,
				id,
				cmd
			})}\n`);
		});
	}
	handleMessage(msg) {
		if (typeof msg.event === "string") {
			for (const listener of this.listeners) try {
				listener({
					event: msg.event,
					...typeof msg.reason === "string" ? { reason: msg.reason } : {},
					...msg.data && typeof msg.data === "object" ? { data: msg.data } : {}
				});
			} catch {}
			return;
		}
		if (typeof msg.id !== "number") return;
		const entry = this.pending.get(msg.id);
		if (!entry) return;
		this.pending.delete(msg.id);
		clearTimeout(entry.timer);
		if (msg.ok) entry.resolve(msg.result ?? null);
		else entry.reject(new Error(typeof msg.error === "string" ? msg.error : "elevated helper error"));
	}
};
function macroId(name) {
	return name.trim().toLowerCase().replace(/[\\/:*?"<>|\s.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "macro";
}
/** Collect `{{param}}` placeholder names referenced across macro actions. */
function extractMacroParams(actions) {
	const found = /* @__PURE__ */ new Set();
	const scan = (value) => {
		if (typeof value !== "string") return;
		for (const match of value.matchAll(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g)) if (match[1]) found.add(match[1]);
	};
	for (const step of actions) {
		scan(step.target);
		scan(step.text);
		scan(step.until);
		scan(step.modifiers);
	}
	return [...found];
}
/** Substitute `{{param}}` placeholders into a fresh copy of `actions`. */
function renderMacroActions(actions, params = {}) {
	const missing = /* @__PURE__ */ new Set();
	const replace = (raw) => {
		if (raw === void 0) return void 0;
		return raw.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_whole, key) => {
			if (Object.prototype.hasOwnProperty.call(params, key) && params[key] !== void 0) return String(params[key]);
			missing.add(key);
			return `{{${key}}}`;
		});
	};
	const rendered = actions.map((step) => {
		const out = { ...step };
		if (step.text !== void 0) out.text = replace(step.text);
		if (step.target !== void 0) out.target = replace(step.target);
		if (step.until !== void 0) out.until = replace(step.until);
		if (step.modifiers !== void 0) out.modifiers = replace(step.modifiers);
		return out;
	});
	if (missing.size > 0) throw new Error(`Macro is missing required parameter(s): ${[...missing].join(", ")}.`);
	return rendered;
}
var MacroStore = class {
	dir;
	constructor(dir = join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "computer-use-macros")) {
		this.dir = dir;
	}
	list() {
		if (!existsSync(this.dir)) return [];
		const out = [];
		for (const file of readdirSync(this.dir)) {
			if (!file.toLowerCase().endsWith(".json")) continue;
			try {
				const path = join(this.dir, file);
				const parsed = JSON.parse(readFileSync(path, "utf8"));
				if (!Array.isArray(parsed.actions) || parsed.actions.length === 0) continue;
				const id = macroId(file.slice(0, -5));
				out.push({
					id,
					name: typeof parsed.name === "string" && parsed.name.trim() !== "" ? parsed.name.trim() : id,
					...typeof parsed.app === "string" && parsed.app.trim() !== "" ? { app: parsed.app.trim() } : {},
					description: typeof parsed.description === "string" ? parsed.description.trim() : "",
					params: extractMacroParams(parsed.actions),
					actions: parsed.actions,
					updatedAt: statSync(path).mtimeMs
				});
			} catch {}
		}
		return out.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
	}
	get(nameOrId) {
		const wanted = macroId(nameOrId);
		return this.list().find((item) => item.id === wanted || item.name.toLowerCase() === nameOrId.trim().toLowerCase());
	}
	save(input) {
		const name = input.name.trim();
		if (name === "") throw new Error("Macro name is required.");
		if (!Array.isArray(input.actions) || input.actions.length === 0) throw new Error("Macro actions must be a non-empty array.");
		if (input.actions.length > 30) throw new Error(`A macro may contain at most 30 actions.`);
		const id = macroId(name);
		const payload = {
			version: 1,
			name,
			...input.app?.trim() ? { app: input.app.trim() } : {},
			description: (input.description ?? "").trim().slice(0, 160),
			actions: input.actions
		};
		mkdirSync(this.dir, { recursive: true });
		const path = join(this.dir, `${id}.json`);
		const tmp = `${path}.${process.pid}.tmp`;
		writeFileSync(tmp, JSON.stringify(payload, null, 2) + "\n", "utf8");
		renameSync(tmp, path);
		return this.get(id);
	}
	remove(nameOrId) {
		const id = this.get(nameOrId)?.id ?? macroId(nameOrId);
		const path = join(this.dir, `${id}.json`);
		if (!existsSync(path)) return false;
		unlinkSync(path);
		return true;
	}
};
//#endregion
//#region lib/types/native/koffi-path.js
/**
* Finds the koffi.node that DSH ships. It is signed by DeepSeek, so Smart App
* Control lets it load where our own compiled cu-helper.exe is refused; a koffi
* installed from npm would be unsigned and no better than the exe.
*/
const RELATIVE = join("app.asar.unpacked", "dsh", "node_modules", "@koromix", "koffi-win32-x64", "win32_x64", "koffi.node");
const IN_NODE_MODULES = join("node_modules", "@koromix", "koffi-win32-x64", "win32_x64", "koffi.node");
/** node_modules/@koromix/... in the folders above the host's entry script, nearest first. */
function besideHost(script) {
	if (!script) return [];
	const found = [];
	for (let dir = dirname(script);; dir = dirname(dir)) {
		found.push(join(dir, IN_NODE_MODULES));
		if (dirname(dir) === dir) return found;
	}
}
function koffiCandidates(env = process.env, script = process.argv[1]) {
	const resources = process.resourcesPath;
	return [
		env.DSH_KOFFI_PATH,
		resources && join(resources, RELATIVE),
		join(dirname(process.execPath), "resources", RELATIVE),
		env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Programs", "DeepSeek Harness", "resources", RELATIVE),
		...besideHost(script)
	].filter((path) => Boolean(path));
}
function findKoffi(env = process.env) {
	return koffiCandidates(env).find((path) => existsSync(path));
}
//#endregion
//#region lib/types/native/native-helper.js
/**
* A HelperLike that runs some commands in-process through the koffi.node DSH
* ships (see worker.ts) and hands everything else to the C# helper.
*
* What may go native depends on what the C# helper has on screen:
* - displays / cursor / foreground: always.
* - screenshot: unless a window card is up (the C# side captures under it).
* - move / click / keys / drag / scroll / type: only while no overlay is
*   shown, since the C# side dodges the pill, lets input through its cards
*   and waits for the instruction box around every pointer or key action.
* - windows / window_at: likewise, since the C# side leaves its own overlay
*   windows and the DSH card out of them.
* If the worker fails to start, every command goes to the C# helper.
*/
const ALWAYS = /* @__PURE__ */ new Set([
	"displays",
	"cursor",
	"foreground"
]);
const NO_CARD = /* @__PURE__ */ new Set(["screenshot"]);
const NO_OVERLAY = /* @__PURE__ */ new Set([
	"move",
	"click",
	"keys",
	"drag",
	"scroll",
	"type",
	"windows",
	"window_at"
]);
/** The worker next to this module: lib/native-worker.js when bundled, lib/types/native/worker.js otherwise. */
function workerPath() {
	const candidates = ["./native-worker.js", "./worker.js"].map((rel) => fileURLToPath(new URL(rel, import.meta.url)));
	return candidates.find((path) => existsSync(path)) ?? candidates[1];
}
var NativeHelper = class {
	fallback;
	log;
	enabled;
	koffiPath;
	worker;
	ready;
	pending = /* @__PURE__ */ new Map();
	nextId = 0;
	broken = false;
	overlay = false;
	cards = /* @__PURE__ */ new Set();
	constructor(fallback, log = () => {}, enabled = () => true, koffiPath = findKoffi() ?? null) {
		this.fallback = fallback;
		this.log = log;
		this.enabled = enabled;
		this.koffiPath = koffiPath;
		this.fallback.onEvent((event) => {
			if (event.event === "helper_exit") {
				this.overlay = false;
				this.cards.clear();
			}
		});
	}
	get available() {
		return this.koffiPath !== null && !this.broken && this.enabled();
	}
	/** Whether a command would run through koffi right now. */
	routesNative(cmd) {
		if (!this.available) return false;
		if (ALWAYS.has(cmd)) return true;
		if (NO_CARD.has(cmd)) return this.cards.size === 0;
		if (NO_OVERLAY.has(cmd)) return !this.overlay && this.cards.size === 0;
		return false;
	}
	async call(cmd, args = {}, timeoutMs = 2e4) {
		if (!this.routesNative(cmd) || args.printHwnd !== void 0 || args.ink !== void 0 || args.ruler !== void 0) {
			this.shows(cmd, args);
			const result = await this.fallback.call(cmd, args, timeoutMs);
			this.hides(cmd, args);
			return result;
		}
		let worker;
		try {
			worker = await this.ensure();
		} catch (error) {
			this.broken = true;
			this.log(`koffi helper unavailable, using the C# helper only: ${error instanceof Error ? error.message : String(error)}`);
			return this.fallback.call(cmd, args, timeoutMs);
		}
		return new Promise((resolve, reject) => {
			const id = ++this.nextId;
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(/* @__PURE__ */ new Error(`computer-use helper timed out on "${cmd}"`));
			}, timeoutMs);
			this.pending.set(id, {
				resolve,
				reject,
				timer
			});
			worker.postMessage({
				id,
				cmd,
				args
			});
		});
	}
	onEvent(listener) {
		return this.fallback.onEvent(listener);
	}
	dispose() {
		this.worker?.terminate();
		this.worker = void 0;
		this.ready = void 0;
		this.fallback.dispose();
	}
	/** Follow what the C# helper shows: count it as shown from the request on, hidden once it is done. */
	shows(cmd, args) {
		if (cmd === "overlay_show") this.overlay = true;
		else if (cmd === "window_card") this.cards.add(String(args.hwnd));
	}
	hides(cmd, args) {
		if (cmd === "overlay_hide") {
			this.overlay = false;
			this.cards.clear();
		} else if (cmd === "window_uncard") this.cards.delete(String(args.hwnd));
	}
	ensure() {
		this.ready ??= new Promise((resolve, reject) => {
			const worker = new Worker(workerPath(), { workerData: { koffiPath: this.koffiPath } });
			worker.unref();
			worker.on("message", (message) => {
				if (message.event === "ready") {
					this.worker = worker;
					this.log(`computer-use: koffi helper ready (${String(this.koffiPath)})`);
					resolve(worker);
					return;
				}
				if (typeof message.id !== "number") return;
				const entry = this.pending.get(message.id);
				if (!entry) return;
				this.pending.delete(message.id);
				clearTimeout(entry.timer);
				if (message.ok) entry.resolve(message.result ?? null);
				else entry.reject(new Error(message.error ?? "helper error"));
			});
			worker.on("error", (error) => {
				this.worker = void 0;
				this.ready = void 0;
				reject(error);
				for (const [id, entry] of this.pending) {
					clearTimeout(entry.timer);
					entry.reject(error);
					this.pending.delete(id);
				}
			});
			worker.on("exit", () => {
				if (this.worker === worker) {
					this.worker = void 0;
					this.ready = void 0;
				}
			});
		});
		return this.ready;
	}
};
//#endregion
//#region lib/types/prompt.js
function promptText(mode, options = {}) {
	const access = mode === "per-app" ? "- Before acting on an app, call request_access once with every app the task needs; the user approves it. Input to apps that are not granted is refused.\n" : "- Access mode is allow-all: you do not need to call list_granted_applications or request_access; open or operate apps directly.\n";
	const officeSynergy = options.hasOfficePlugin ? "- Word / Excel / PowerPoint / WPS document editing: @copylee/dsh-office is active — prefer its office_* COM tools (faster, background, exact formatting/formulas/charts) instead of clicking Office menus; only use computer-use for dialogs or UI outside office_* scope.\n" : "";
	const handOff = options.handOff === false ? "- Waiting for the user on screen is turned off (they may be away or on remote control): show_user cannot wait or offer choices, so ask in chat when a step needs them.\n" : "";
	const quiet = "- Work mode is " + (options.workMode === "background" ? "background" : "quiet") + ": the user keeps using this computer while you work, so stay out of their way. Open or pick the window to work in with open_application or windows focus: it becomes your work window and stays where it is, behind the user’s windows; your screenshots draw it in at its place, so act on what you see. Clicks on controls, typing into fields (click the field first, or give type a target) and scrolling run in the background through UI Automation without moving the user’s pointer or taking their keyboard; prefer target names, ui_action and app tools (office_*, CDP) that work there. The user typing or clicking elsewhere is their own work, not an intervention.\n";
	return `# Computer use (Windows desktop)
You can see and operate the user's Windows computer with the computer, computer_batch, open_application, windows, ui_elements, clipboard and app_skill tools.
${access}${officeSynergy}${handOff}${options.workMode === "quiet" ? quiet + "- Steps with no background route (keyboard shortcuts, drags, right clicks, controls UI Automation cannot press) briefly borrow the foreground and give it back; batch such steps together and keep them few.\n" : options.workMode === "background" ? quiet + "- Desktop programs you start with open_application in background mode run on a hidden background desktop: the user never sees them, your screenshots show that window alone, and only background actions work there. Close them with windows close when done.\n- Background mode never takes the foreground: steps with no background route (keyboard shortcuts, drags, right clicks, controls UI Automation cannot press) fail with NEEDS_FOREGROUND. Look for another background route first; if there is none, call request_access with foreground: true and a one-line reason, which asks the user to let you use the foreground for the rest of this turn.\n" : options.workMode === "efficient" || options.workMode === void 0 ? "- Efficient mode: infer whether the user wants to watch the process or only wants the final result. For lookup, summary, or background chores (\"查一下…\", \"帮我整理…\"), stay silent in background browser tabs so you do not disturb them. When the user clearly wants to see it happen or interact with the opened page (\"打开 XX 给我看\", \"打开 XX 逗它玩/演示/逛逛\", \"在我的浏览器里打开…\"), bring the page to the front (pass visible: true to browser open, or call browser show) so they can watch live rather than keeping it hidden.\n" : ""}${options.browser ? "- Web pages: start with browser open. When the user asks for their Chrome or Edge, select lane \"user\" and click numbered elements from its snapshot. Pass visible: true to browser open (or call browser show) whenever the user wants to watch the page or jump straight to it; otherwise keep it in a background tab so you do not disturb their screen. To wait for streaming replies or page updates, always use browser wait (never shell sleep) so the user can skip early. It works tabs over the DevTools protocol (read with snapshot or read, act by element number); use computer on a browser window only for what the browser tool cannot do.\n" : ""}${options.interactive || options.workMode === "collab" ? "- Collaboration mode is on: when several candidates fit (which file, contact, row), ring them with show_user choices so the user clicks the one they mean; before an irreversible step, circle it and wait for their go-ahead.\n" : ""}- If the task begins with an app, open it right away with open_application (after request_access when the app is not granted yet): it returns the screenshot, so do not take one first. Otherwise start with a screenshot (computer action "screenshot") unless you just received one. All coordinates are pixels of the latest screenshot; the plugin converts them for DPI and scaling.
- Open or switch apps with open_application (by name; it also finds desktop shortcuts) rather than hunting through the taskbar or Start menu or starting GUI apps from a shell. Use windows to see which windows exist; each line shows the process .exe. Apps closed to the system tray (QQ, 微信...) are still running: open_application restores them from their tray icon. Do not start a second copy of a running app unless the user explicitly asks for one (then pass new_instance: true), and never show or kill its hidden windows from a shell (Electron / Qt apps freeze, and a second QQ / WeChat asks for another login).
- Close only windows you opened and no longer need. Keep requested results visible. Do not run bulk window cleanup unless the user explicitly requests it.
- Leave the host window unchanged by default; card or minimize is an explicit layout choice. Never type into the host window or assume it has moved.
- If a window is covered, focus the exact target when necessary; do not minimize other windows to clear the view.
- Prefer reliable keyboard shortcuts (ctrl+l for a browser address bar, ctrl+s, alt+F4, ctrl+t). Click what you see: aim at the centre of the control in the latest screenshot and click its coordinate; that is a real mouse click, which works in every app. When the control has readable text or a name, also pass label (e.g. label: "输出PDF"): coordinates read off a screenshot can be tens of pixels off, and the plugin then moves the click onto the control with that name. Small targets (links, icons, "查看全文") deserve a zoom first (its top/left tick ruler shows exact full-screenshot coordinates). On dense lists or apps with sparse UI trees (QQ, WeChat, custom-drawn UIs), or whenever a coordinate click lands on the wrong row/item, use target ("我的手机", "发送") or ui_elements with ocr: true and query set to the visible label instead of guessing nearby coordinates again. When text is too small to read, zoom once on a generous region that contains everything you need (zooming step by step wastes calls).
- Actions return a fresh screenshot taken once the screen stops changing (page loads included, up to a few seconds), so you rarely need wait. If something is still loading or streaming, ALWAYS use the plugin's wait action (browser action "wait" for browser tabs, or computer action "wait" for desktop windows) — NEVER use shell sleep commands (sleep, Start-Sleep, timeout), because only the plugin's wait shows the timer and lets the user click "跳过等待" to skip early. computer wait also returns a screenshot, so never follow it with a separate screenshot call. Explicit screenshot and zoom skip sending duplicate pixels when nothing changed (pass force: true to capture anyway); pass detail: "low" when you only need a quick visual confirmation rather than reading small text.
- When the overlay is enabled, a colored pointer cursor with a subtle click ripple briefly stays visible in the next screenshot at the click position (blue = left click, purple = double click, green = right click, cyan = middle click, orange = triple click) so you can verify exactly where your click landed. If you see a repeat-click warning on the same spot, inspect the screen before clicking again.
- For windows with sparse or empty UI Automation trees (canvas UIs, games, custom-drawn apps), use ui_elements with ocr: true to read visible text and clickable center coordinates via built-in Windows OCR; target lookups and ui_elements with text: true also fall back to Windows OCR automatically when UIA finds nothing. To look up specific controls without dumping the whole tree, pass query and/or role to ui_elements (e.g. query: "保存", role: "Button"). For idempotent native UIA operations (checking/unchecking checkboxes, expanding trees/menus, selecting list items, or setting values directly), use computer action "ui_action" with target and operation ("set_checked" | "expand" | "collapse" | "select" | "set_value" | "invoke" | "focus") — verified ui_action calls return their read-back state automatically without taking a redundant screenshot (pass feedback: "screenshot" when visual inspection is needed, or feedback: "none"/"diff" on other actions to save time and tokens). On repeated inspections of the same window, pass diff: true to ui_elements to receive only added/changed/removed controls and save tokens. On dense UIs with duplicate button labels, use ui_elements with marks: true to get a Set-of-Marks numbered screenshot and click or type by target "#12" (marks expire automatically after any action or window change). When CDP is enabled in settings, ui_elements with cdp: true reads visible DOM elements of the active matched browser tab.
- When replacing text in an existing field, pass replace: true to type so it selects all and replaces in one step. Password fields are protected by default: never attempt to type passwords; circle the field with show_user (wait: true) so the user types it, then continue.
- When the user asks you to write something in an app, enter it there with type, even long or multi-line Markdown: the user watches it appear (long text is streamed in paragraph by paragraph, literally, without the editor's auto-formatting getting in the way). Do not write the file from a shell and reopen it instead, and do not put text on the clipboard with shell commands (Set-Clipboard, clip): that clutters the user's clipboard history.
- App skills & macros: open_application returns your saved notes for the app it opens; follow them instead of rediscovering how the app behaves. After working out an unfamiliar app (or finding a note wrong), record the reusable part with app_skill rather than in general memory. For repeatable multi-step routines, save parameterized sequences via app_skill save_macro and replay them with computer_batch macro.
- Saving: in any Save As dialog do not click through folders; press alt+n (file name box), ctrl+a, type the full path including the file name, then Return. Office apps: F12 opens that classic dialog directly. To check a saved file, look at the exact path; never search a whole drive or user profile recursively.
- Be fast: what the user waits for is mostly the number of calls you make (each costs seconds). Once you have seen the app's window, put everything predictable into ONE computer_batch, including steps whose target is not on screen yet: name the control with target ("保存", "按钮:确定") instead of a coordinate, and use wait with until ("window:另存为") for a dialog to appear before keys meant for it. Do not end a batch with wait or follow it with a wait or a screenshot: its result already is the settled screen. Do not split work into two batches just to look in between when the second does not depend on what you would see (type the text and format it in the same batch). If you will need to read small text, end the batch with zoom; to read what a window says (a document, a page, a reply, a log) use ui_elements with text: true or finish: "text" instead of scrolling and zooming screenshots. Keep your own text between calls to a line. Avoid shell commands for things you can see on screen.
- When two controls share a name, ui_elements reports automationId; use target "id:<AutomationId>" (or "#<AutomationId>") to pick the intended one.
- When driving the desktop directly, open HTTP(S) URLs with open_application. To use the user's current Chrome, bring it forward by name first and then pass the URL. This opens a work tab in the current verified browser window when supported. Keep browser chrome and the DeepSeek Harness Web tab untouched. Use new_instance only if the user asks for a separate window.
- To see more of a page or list, scroll (action "scroll" with coordinate over the area, scroll_direction, scroll_amount 5-10) instead of hunting with zoom; for long web pages Page Down / End keys also work.
- If a dedicated tool fits the whole task better (an API, or browser automation attached to the user's own browser), choose it at the start; do not switch tools halfway through a task that is going fine on screen.
- Do not enter passwords, payment details or solve CAPTCHAs: hand that step to the user with show_user (circle the spot, short note, wait: true) instead of stopping. Also use show_user (without wait) to point at what you mean when you talk about something on screen, and show_user choices when the user must pick one of several things you see. Ask before irreversible actions (sending messages, deleting, purchasing) unless the user clearly asked for them.
- The user sees an orange border and can press Esc to pause you at any time, or intervene directly with mouse clicks, scrolling, or typing. When an action reports the user intervened (along with a list of recent user actions such as which button/tab they clicked and where), inspect the new screenshot, respect their intent, and adapt your plan instead of undoing or repeating over what they just did. The user can also pause you and draw on the screen: an [On-screen feedback] message brings their note, the numbered marks' boxes and a screenshot with the marks painted in; act on it first. Red marks are no-go zones: input there is blocked for the rest of the turn. A [Demonstration] message lists what the user did to show you a step: continue their way.`;
}
//#endregion
//#region lib/types/skills.js
/**
* App skills: short notes on how to operate one application, kept by the agent
* (and editable by the user) as one Markdown file per app. Only a one-line
* catalog goes into the system prompt; the notes themselves are handed over
* when the app is opened, or read on demand.
*
* File format (front matter is optional):
*   ---
*   app: Obsidian
*   match: obsidian.exe, obsidian
*   summary: 打字规律、新建笔记
*   ---
*   - notes...
*
* The plugin ships a few built-in skills; a user file with the same id
* overrides one, and `disabled: true` hides it.
*/
/** Notes longer than this must be condensed before more is added. */
const SKILL_MAX_CHARS = 4e3;
/** Host processes shared by many apps: never a way to recognise one app. */
const GENERIC_HOSTS = /^(applicationframehost|explorer|msedgewebview2|javaw?|python\w*|electron)(\.exe)?$/i;
function skillId(app) {
	return app.trim().toLowerCase().replace(/\.exe$/, "").replace(/[\\/:*?"<>|\s.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "app";
}
function parseSkill(text, fallbackApp) {
	const out = {
		app: fallbackApp,
		match: [],
		summary: "",
		content: text.trim(),
		disabled: false,
		extend: false
	};
	const front = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
	if (!front) return out;
	out.content = text.slice(front[0].length).trim();
	for (const line of front[1].split(/\r?\n/)) {
		const pair = /^([a-z]+)\s*:\s*(.*)$/i.exec(line.trim());
		if (!pair) continue;
		const key = pair[1].toLowerCase();
		const value = pair[2].trim();
		if (key === "app" && value) out.app = value;
		else if (key === "match") out.match = value.split(/[,，]/).map((item) => item.trim()).filter(Boolean);
		else if (key === "summary") out.summary = value;
		else if (key === "disabled") out.disabled = value === "true";
		else if (key === "extends") out.extend = value === "builtin";
	}
	return out;
}
function formatSkill(skill, disabled = false, extend = false) {
	const head = [
		`app: ${skill.app}`,
		`match: ${skill.match.join(", ")}`,
		`summary: ${skill.summary.replace(/\r?\n/g, " ")}`
	];
	if (disabled) head.push("disabled: true");
	if (extend) head.push("extends: builtin");
	return `---\n${head.join("\n")}\n---\n${skill.content.trim()}\n`;
}
var SkillStore = class {
	builtinDir;
	userDir;
	constructor(builtinDir, userDir = join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "computer-use-skills")) {
		this.builtinDir = builtinDir;
		this.userDir = userDir;
	}
	load(dir, source) {
		const map = /* @__PURE__ */ new Map();
		if (!existsSync(dir)) return map;
		for (const name of readdirSync(dir)) {
			if (!name.toLowerCase().endsWith(".md")) continue;
			try {
				const path = join(dir, name);
				const parsed = parseSkill(readFileSync(path, "utf8"), name.slice(0, -3));
				const id = skillId(name.slice(0, -3));
				map.set(id, {
					id,
					app: parsed.app,
					match: parsed.match.length > 0 ? parsed.match : [parsed.app],
					summary: parsed.summary,
					content: parsed.content,
					source,
					overrides: false,
					updatedAt: statSync(path).mtimeMs,
					disabled: parsed.disabled,
					extend: parsed.extend
				});
			} catch {}
		}
		return map;
	}
	/** Every active skill, user files first in precedence, sorted by app name. */
	list() {
		const builtin = this.load(this.builtinDir, "builtin");
		const user = this.load(this.userDir, "user");
		const out = [];
		for (const [id, skill] of user) {
			if (skill.disabled) continue;
			const { disabled: _disabled, extend, ...rest } = skill;
			const base = extend ? builtin.get(id) : void 0;
			if (base) out.push({
				...rest,
				app: base.app,
				match: [.../* @__PURE__ */ new Set([...base.match, ...rest.match])],
				summary: rest.summary || base.summary,
				content: `${base.content}\n${rest.content}`.trim(),
				overrides: true
			});
			else out.push({
				...rest,
				overrides: builtin.has(id)
			});
		}
		for (const [id, skill] of builtin) {
			if (user.has(id)) continue;
			const { disabled: _disabled, extend: _extend, ...rest } = skill;
			out.push(rest);
		}
		return out.sort((a, b) => a.app.localeCompare(b.app, "zh-CN"));
	}
	get(id) {
		const wanted = skillId(id);
		return this.list().find((skill) => skill.id === wanted);
	}
	/** The skill for an app by name, or for a window by its executable. */
	find(name, win) {
		const skills = this.list();
		const wanted = skillId(name);
		return skills.find((skill) => skill.id === wanted) ?? skills.find((skill) => skill.match.some((item) => skillId(item) === wanted)) ?? (win ? skills.find((skill) => skill.match.some((item) => !GENERIC_HOSTS.test(item) && appMatches(item, win))) : void 0);
	}
	/** One line per skill for the system prompt. */
	catalog() {
		return this.list().map((skill) => `${skill.app}${skill.summary ? ` (${skill.summary})` : ""}`).join("; ");
	}
	save(input, id = skillId(input.app), extend = false) {
		const app = input.app.trim();
		if (app === "") throw new Error("app is required.");
		const content = input.content.trim();
		if (content === "") throw new Error("content is empty.");
		const total = content.length + (extend ? (this.load(this.builtinDir, "builtin").get(skillId(id))?.content.length ?? 0) + 1 : 0);
		if (total > 4e3) throw new Error(`The skill would be ${total} characters; the limit is ${SKILL_MAX_CHARS}. Condense it (merge duplicates, drop one-off details) and write it again.`);
		const previous = this.get(id);
		const match = [...new Set([
			...input.match ?? [],
			...previous?.match ?? [],
			app
		].map((item) => item.trim()).filter((item) => item !== "" && !GENERIC_HOSTS.test(item)))];
		const summary = (input.summary ?? previous?.summary ?? "").trim().slice(0, 80);
		mkdirSync(this.userDir, { recursive: true });
		const path = join(this.userDir, `${skillId(id)}.md`);
		const tmp = `${path}.tmp`;
		writeFileSync(tmp, formatSkill({
			app,
			match,
			summary,
			content
		}, false, extend), "utf8");
		renameSync(tmp, path);
		return this.get(id);
	}
	append(app, text, extra = {}) {
		const previous = this.find(app);
		if (!previous) return this.save({
			app,
			content: text.trim(),
			...extra
		});
		const own = this.load(this.userDir, "user").get(previous.id);
		if (this.load(this.builtinDir, "builtin").has(previous.id) && (!own || own.extend)) return this.save({
			app: previous.app,
			content: own ? `${own.content}\n${text.trim()}` : text.trim(),
			...extra
		}, previous.id, true);
		return this.save({
			app: previous.app,
			content: `${previous.content}\n${text.trim()}`,
			...extra
		}, previous.id);
	}
	/** Delete a user skill; a built-in one is hidden by a disabled override. */
	remove(id) {
		const wanted = skillId(id);
		const path = join(this.userDir, `${wanted}.md`);
		const builtin = this.load(this.builtinDir, "builtin").get(wanted);
		if (builtin) {
			mkdirSync(this.userDir, { recursive: true });
			writeFileSync(path, formatSkill({
				app: builtin.app,
				match: builtin.match,
				summary: builtin.summary,
				content: ""
			}, true), "utf8");
		} else if (existsSync(path)) unlinkSync(path);
	}
	/** Drop the user's override so the built-in skill applies again. */
	reset(id) {
		const path = join(this.userDir, `${skillId(id)}.md`);
		if (existsSync(path)) unlinkSync(path);
	}
};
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
//#region lib/types/effort.js
/**
* Quick steps: while the agent is operating the computer, each model request
* is "look at the screenshot, pick the next click". Deliberating over that
* costs seconds per step and is what makes the motion feel halting, so those
* requests can run at the model's lowest reasoning effort. Requests that are
* not part of operating (planning from the user's message, turns that never
* touch the computer) keep the session's own setting.
*/
/**
* Has this turn started operating the computer: is there a result of one of
* this plugin's tools since the user's last message?
*
* It has to hold for the rest of the turn, not only right after such a result:
* the replies written at the lowered effort carry no reasoning, and a provider
* in thinking mode refuses a turn whose earlier tool-calling replies lack it
* (DeepSeek: "content[].thinking ... must be passed back"). So once a turn has
* a reply written without thinking, every later request of that turn goes
* without it too.
*/
function isOperating(messages, ownTools) {
	let start = messages.length;
	while (start > 0 && messages[start - 1]?.role !== "user") start--;
	const names = /* @__PURE__ */ new Map();
	for (let index = start; index < messages.length; index++) {
		const message = messages[index];
		if (message?.role === "assistant" && Array.isArray(message.content)) {
			for (const part of message.content) if (part.type === "tool-call" && typeof part.id === "string" && typeof part.name === "string") names.set(part.id, part.name);
		} else if (message?.role === "tool" && typeof message.toolCallId === "string") {
			const name = names.get(message.toolCallId);
			if (name !== void 0 && ownTools.has(name)) return true;
		}
	}
	return false;
}
/** Effort ids that mean "do not deliberate", best first. Only an exact, advertised id is ever used. */
const LOWEST = [
	"off",
	"none",
	"disabled",
	"minimal",
	"low"
];
/** The lowest reasoning effort a model offers, or undefined when it offers none we recognise. */
function lowestEffort(efforts) {
	if (!Array.isArray(efforts)) return void 0;
	const ids = new Set(efforts.map((effort) => String(effort.id).toLowerCase()));
	const pick = LOWEST.find((id) => ids.has(id));
	return pick === void 0 ? void 0 : efforts.find((effort) => String(effort.id).toLowerCase() === pick).id;
}
/**
* Without deliberation the model now and then writes a tool call whose
* arguments are not valid JSON, which the adapter raises as
* MALFORMED_RESPONSE and which would end the turn. Such a reply is thrown
* away and asked for again. The reply is held back until it is complete, as
* events already passed on could not be taken back.
*/
async function* retryMalformed(run, attempts = 3) {
	for (let attempt = 1;; attempt++) {
		const events = [];
		try {
			for await (const event of run()) events.push(event);
		} catch (error) {
			if (attempt < attempts && error?.code === "MALFORMED_RESPONSE") continue;
			throw error;
		}
		yield* events;
		return;
	}
}
//#endregion
//#region lib/types/update-check.js
/**
* Concurrent plugin update check probing both npmjs and npmmirror so users in
* mainland China and overseas both get fast, reliable latest-version feedback.
*/
const REGISTRIES = [{
	name: "npmjs",
	url: "https://registry.npmjs.org/@copylee%2fdsh-computer-use/latest"
}, {
	name: "npmmirror",
	url: "https://registry.npmmirror.com/@copylee%2fdsh-computer-use/latest"
}];
/** Compare two semver strings (major.minor.patch); returns >0 when `a > b`. */
function compareSemver(a, b) {
	const parse = (v) => {
		const parts = (v.trim().replace(/^v/i, "").split("-")[0] ?? "").split(".").map((n) => Number.parseInt(n, 10));
		return [
			parts[0] || 0,
			parts[1] || 0,
			parts[2] || 0
		];
	};
	const [a1, a2, a3] = parse(a);
	const [b1, b2, b3] = parse(b);
	if (a1 !== b1) return a1 - b1;
	if (a2 !== b2) return a2 - b2;
	return a3 - b3;
}
/** Race npmjs & npmmirror concurrently and return the highest valid version found. */
async function checkForUpdate(current, fetchImpl = fetch, timeoutMs = 4500) {
	const results = await Promise.allSettled(REGISTRIES.map(async (reg) => {
		const res = await fetchImpl(reg.url, {
			headers: {
				accept: "application/json",
				"cache-control": "no-cache"
			},
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (!res.ok) throw new Error(`${reg.name}: HTTP ${res.status}`);
		const body = await res.json();
		if (typeof body.version !== "string" || !/^\d+\.\d+\.\d+/.test(body.version)) throw new Error(`${reg.name}: invalid version`);
		return {
			source: reg.name,
			version: body.version
		};
	}));
	let best;
	for (const item of results) {
		if (item.status !== "fulfilled") continue;
		if (!best || compareSemver(item.value.version, best.version) > 0) best = item.value;
	}
	if (!best) return {
		current,
		hasUpdate: false,
		error: "无法连接 npmjs 或 npmmirror 检测更新"
	};
	return {
		current,
		latest: best.version,
		hasUpdate: compareSemver(best.version, current) > 0,
		source: best.source
	};
}
//#endregion
//#region lib/types/browser/connection.js
/**
* A DevTools-protocol connection to a whole browser (flattened sessions):
* commands go out with an optional sessionId, results and events come back.
* Two transports share it: the agent browser's --remote-debugging-pipe, and
* the browser extension's relay (see extension-bridge.ts).
*/
/** Shared bookkeeping: ids, pending replies, listeners; the transport only writes and feeds messages in. */
var MessageConnection = class {
	nextId = 0;
	pending = /* @__PURE__ */ new Map();
	listeners = /* @__PURE__ */ new Set();
	closeListeners = /* @__PURE__ */ new Set();
	closed = false;
	send(method, params = {}, sessionId, timeoutMs = 15e3) {
		if (this.closed) return Promise.reject(/* @__PURE__ */ new Error("The browser connection is closed."));
		const id = ++this.nextId;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(/* @__PURE__ */ new Error(`The browser did not answer ${method} in time.`));
			}, timeoutMs);
			this.pending.set(id, {
				resolve: (value) => resolve(value),
				reject,
				timer,
				method
			});
			try {
				this.write({
					id,
					method,
					params,
					...sessionId ? { sessionId } : {}
				});
			} catch (error) {
				clearTimeout(timer);
				this.pending.delete(id);
				reject(error instanceof Error ? error : new Error(String(error)));
			}
		});
	}
	receive(message) {
		if (typeof message.id === "number") {
			const waiting = this.pending.get(message.id);
			if (!waiting) return;
			this.pending.delete(message.id);
			clearTimeout(waiting.timer);
			const error = message.error;
			if (error) waiting.reject(/* @__PURE__ */ new Error(`${waiting.method}: ${error.message ?? "failed"}`));
			else waiting.resolve(message.result ?? {});
			return;
		}
		if (typeof message.method === "string") {
			const event = {
				method: message.method,
				params: message.params ?? {},
				...typeof message.sessionId === "string" ? { sessionId: message.sessionId } : {}
			};
			for (const listener of this.listeners) try {
				listener(event);
			} catch {}
		}
	}
	closedByPeer() {
		if (this.closed) return;
		this.closed = true;
		for (const [, waiting] of this.pending) {
			clearTimeout(waiting.timer);
			waiting.reject(/* @__PURE__ */ new Error("The browser connection closed."));
		}
		this.pending.clear();
		for (const listener of this.closeListeners) try {
			listener();
		} catch {}
	}
	on(listener) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
	onClose(listener) {
		this.closeListeners.add(listener);
		return () => {
			this.closeListeners.delete(listener);
		};
	}
};
/** --remote-debugging-pipe: messages are JSON separated by NUL bytes on fds 3 (to the browser) and 4 (from it). */
var PipeConnection = class extends MessageConnection {
	out;
	buffer = "";
	constructor(out, input) {
		super();
		this.out = out;
		input.on("data", (chunk) => {
			this.buffer += chunk.toString();
			for (let at = this.buffer.indexOf("\0"); at >= 0; at = this.buffer.indexOf("\0")) {
				const raw = this.buffer.slice(0, at);
				this.buffer = this.buffer.slice(at + 1);
				try {
					this.receive(JSON.parse(raw));
				} catch {}
			}
		});
		input.on("close", () => this.closedByPeer());
		input.on("error", () => this.closedByPeer());
	}
	write(message) {
		this.out.write(`${JSON.stringify(message)}\0`);
	}
	close() {
		this.closedByPeer();
	}
};
//#endregion
//#region lib/types/browser/agent-browser.js
/**
* The agent browser: a Chrome or Edge of the plugin's own, with its own
* profile, driven over --remote-debugging-pipe (no port another program could
* reach). Its window sits off screen and Chromium is told not to pause pages
* it considers hidden, so the agent works in it while the user keeps the
* screen; `show` brings it on screen when the user has to step in (a login).
*/
/** Where the window waits while the agent works: far off every display. */
const OFFSCREEN = {
	left: -32e3,
	top: -32e3
};
const WINDOW_SIZE = {
	width: 1280,
	height: 900
};
function chromiumFlags(profile) {
	return [
		"--remote-debugging-pipe",
		`--user-data-dir=${profile}`,
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-session-crashed-bubble",
		"--hide-crash-restore-bubble",
		"--disable-features=CalculateNativeWinOcclusion",
		"--disable-backgrounding-occluded-windows",
		"--disable-renderer-backgrounding",
		"--disable-background-timer-throttling",
		`--window-position=${OFFSCREEN.left},${OFFSCREEN.top}`,
		`--window-size=${WINDOW_SIZE.width},${WINDOW_SIZE.height}`,
		"about:blank"
	];
}
function candidates(kind) {
	const pf = process.env.ProgramFiles ?? "C:\\Program Files";
	const pf86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
	const local = process.env.LOCALAPPDATA ?? "";
	const chrome = [
		join(pf, "Google", "Chrome", "Application", "chrome.exe"),
		join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
		...local ? [join(local, "Google", "Chrome", "Application", "chrome.exe")] : []
	].map((path) => ({
		kind: "chrome",
		path
	}));
	const edge = [join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"), join(pf, "Microsoft", "Edge", "Application", "msedge.exe")].map((path) => ({
		kind: "edge",
		path
	}));
	return kind === "edge" ? [...edge, ...chrome] : [...chrome, ...edge];
}
function findBrowser(kind, exists = existsSync) {
	return candidates(kind).find((item) => exists(item.path));
}
function profileRoot() {
	return join(process.env.LOCALAPPDATA ?? tmpdir(), "dsh-computer-use", "agent-browser");
}
var AgentBrowser = class {
	kind;
	log;
	child;
	connection;
	starting;
	/** Which browser runs now. */
	info;
	constructor(kind, log = () => {}) {
		this.kind = kind;
		this.log = log;
	}
	get running() {
		return this.connection !== void 0 && !this.connection.closed;
	}
	/** The connection, starting the browser if needed. */
	async connect() {
		if (this.connection && !this.connection.closed) return this.connection;
		this.starting ??= this.start().finally(() => {
			this.starting = void 0;
		});
		return this.starting;
	}
	async start() {
		const found = findBrowser(this.kind());
		if (!found) throw new Error("Neither Chrome nor Edge was found for the agent browser.");
		const profile = join(profileRoot(), found.kind);
		await mkdir(profile, { recursive: true });
		const child = spawn(found.path, chromiumFlags(profile), {
			stdio: [
				"ignore",
				"ignore",
				"ignore",
				"pipe",
				"pipe"
			],
			windowsHide: false
		});
		const out = child.stdio[3];
		const input = child.stdio[4];
		if (!out || !input) {
			child.kill();
			throw new Error("Could not open the agent browser’s DevTools pipe.");
		}
		const connection = new PipeConnection(out, input);
		child.on("exit", () => {
			connection.close();
			if (this.child === child) {
				this.child = void 0;
				this.info = void 0;
			}
		});
		child.on("error", (error) => {
			this.log(`agent browser: ${error.message}`);
			connection.close();
		});
		try {
			await connection.send("Browser.getVersion", {}, void 0, 2e4);
		} catch (error) {
			child.kill();
			throw new Error(`The agent browser did not start (${error instanceof Error ? error.message : String(error)}). If it is already open from an earlier session, close it and retry.`);
		}
		this.child = child;
		this.connection = connection;
		this.info = {
			...found,
			pid: child.pid ?? 0
		};
		return connection;
	}
	/** Close the agent browser (its profile, logins included, stays on disk). */
	async stop() {
		const connection = this.connection;
		this.connection = void 0;
		if (connection && !connection.closed) await connection.send("Browser.close", {}, void 0, 3e3).catch(() => void 0);
		connection?.close();
		this.child?.kill();
		this.child = void 0;
		this.info = void 0;
	}
};
//#endregion
//#region lib/types/browser/pipe-probe.js
/**
* Is a named pipe ready to accept a client right now?
*
* Connecting to a pipe whose only instance is taken (another DSH window holds
* the browser host) makes libuv wait for it with WaitNamedPipe(30 s) on a
* worker thread. That wait cannot be cancelled and keeps the process from
* exiting, so ask first with a 1 ms WaitNamedPipeW, which takes no instance.
*/
let waitNamedPipe;
/** true: an instance is free; false: busy or no such pipe; undefined: can't tell (no koffi). */
function pipeReady(path) {
	if (process.platform !== "win32") return void 0;
	if (waitNamedPipe === void 0) try {
		const koffiPath = findKoffi();
		if (!koffiPath) waitNamedPipe = null;
		else waitNamedPipe = createRequire(import.meta.url)(koffiPath).load("kernel32.dll").func("int __stdcall WaitNamedPipeW(str16 name, uint32_t timeout)");
	} catch {
		waitNamedPipe = null;
	}
	if (!waitNamedPipe) return void 0;
	try {
		return waitNamedPipe(path, 1) !== 0;
	} catch {
		return;
	}
}
//#endregion
//#region lib/types/browser/extension-bridge.js
/**
* The plugin's end of the browser extension: the named pipe its native-messaging
* host (the helper exe, copied as browser-host-<hash>.exe; see helper/BrowserHost.cs)
* serves, and the one-click install that puts the extension, the host and its
* registration in place.
*
* The host owns the pipe and the plugin connects to it: DSH may run elevated,
* and a pipe an elevated process creates refuses the browser's processes.
*
* Both ends prove they hold the secret written at install time (an HMAC over
* the other side's nonce) before any protocol message passes.
*/
const HOST_NAME = "com.copylee.dsh_computer_use";
const EXTENSION_ID = "jcbhdmbfgadmpmaamojffgkopehmkbad";
const REGISTRY_KEYS = {
	chrome: `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`,
	edge: `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${HOST_NAME}`
};
function root() {
	return join(process.env.LOCALAPPDATA ?? tmpdir(), "dsh-computer-use");
}
const extensionDir = () => join(root(), "browser-extension");
const hostDir = () => join(root(), "browser-host");
const secretPath = () => join(hostDir(), "secret.key");
const manifestPath = () => join(hostDir(), `${HOST_NAME}.json`);
/** One pipe per Windows user, so two people on one machine never meet. */
function pipeName() {
	return `\\\\.\\pipe\\dsh-computer-use-browser-${createHash("sha256").update(`${userInfo().username}\0${root()}`).digest("hex").slice(0, 12)}`;
}
/** A folder at the package root (lib/ is one level down, src/browser/ two), found by a file it holds. */
function packageDir(name) {
	const marker = "manifest.json";
	const candidates = [
		`../${name}`,
		`../../${name}`,
		`../../../${name}`
	].map((rel) => fileURLToPath(new URL(rel, import.meta.url)));
	return candidates.find((path) => existsSync(join(path, marker)) && existsSync(join(path, "..", "package.json"))) ?? candidates[0];
}
let packagedVersion;
/** The extension version this plugin ships (and keeps in the folder the browser loads). */
function packagedExtensionVersion() {
	packagedVersion ??= readFile(join(packageDir("extension"), "manifest.json"), "utf8").then((text) => {
		const v = JSON.parse(text).version;
		return typeof v === "string" ? v : void 0;
	}).catch(() => void 0);
	return packagedVersion;
}
async function treeHash(dir) {
	const hash = createHash("sha256");
	const walk = async (at) => {
		const entries = await readdir(at, { withFileTypes: true }).catch(() => []);
		for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
			const path = join(at, entry.name);
			hash.update(entry.name).update("\0");
			if (entry.isDirectory()) await walk(path);
			else hash.update(await readFile(path)).update("\0");
		}
	};
	await walk(dir);
	return hash.digest("hex");
}
const hmac = (secret, nonce) => createHmac("sha256", secret).update(nonce).digest("hex");
const same = (a, b) => typeof a === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** The relay to one browser's extension, as JSON lines over the host's pipe. */
var ExtensionConnection = class extends MessageConnection {
	socket;
	product;
	version;
	constructor(socket, onHello) {
		super();
		this.socket = socket;
		let buffer = "";
		socket.on("data", (chunk) => {
			buffer += chunk;
			for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
				const line = buffer.slice(0, at);
				buffer = buffer.slice(at + 1);
				let message;
				try {
					message = JSON.parse(line);
				} catch {
					continue;
				}
				if (message.type === "extension-hello") {
					this.product = typeof message.product === "string" ? message.product : void 0;
					this.version = typeof message.version === "string" ? message.version : void 0;
					onHello();
					continue;
				}
				this.receive(message);
			}
		});
		socket.on("close", () => this.closedByPeer());
	}
	write(message) {
		this.socket.write(`${JSON.stringify(message)}\n`);
	}
	/** A message for the extension itself rather than a protocol command. */
	tell(message) {
		try {
			this.write(message);
		} catch {}
	}
	close() {
		this.socket.destroy();
		this.closedByPeer();
	}
};
const CONNECT_TIMEOUT_MS = 2e3;
var ExtensionBridge = class {
	log;
	pollMs;
	started = false;
	connecting = false;
	live = [];
	retry;
	/** The connect in flight: a busy pipe (another DSH holds the host) makes Windows retry it for 30 s. */
	attempt;
	disposed = false;
	listeners = /* @__PURE__ */ new Set();
	constructor(log = () => {}, pollMs = 1500) {
		this.log = log;
		this.pollMs = pollMs;
	}
	/** The first browser that connected wins; another one waits until it goes. */
	get connection() {
		return this.live.find((conn) => !conn.closed && conn.product !== void 0);
	}
	get product() {
		return this.live.find((conn) => !conn.closed && conn.product !== void 0)?.product;
	}
	/** Called when a browser's extension comes up (BrowserLanes starts listening to it). */
	onConnect(listener) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
	/** Look for a browser's host every pollMs while none is connected. */
	start() {
		if (this.started || this.disposed) return;
		this.started = true;
		this.poll();
	}
	poll() {
		if (this.disposed) return;
		this.retry = setTimeout(() => this.poll(), this.pollMs);
		this.retry.unref?.();
		if (this.connecting || this.live.some((conn) => !conn.closed)) return;
		if (pipeReady(pipeName()) === false) return;
		this.connecting = true;
		const socket = connect(pipeName());
		this.attempt = socket;
		const giveUp = setTimeout(() => socket.destroy(), CONNECT_TIMEOUT_MS);
		giveUp.unref();
		socket.unref();
		socket.on("close", () => {
			clearTimeout(giveUp);
			if (this.attempt === socket) {
				this.attempt = void 0;
				this.connecting = false;
			}
		});
		socket.on("error", () => {
			this.connecting = false;
		});
		socket.once("connect", () => {
			clearTimeout(giveUp);
			socket.ref();
			if (this.attempt === socket) this.attempt = void 0;
			this.accept(socket).catch(() => socket.destroy()).finally(() => {
				this.connecting = false;
			});
		});
	}
	async accept(socket) {
		socket.setEncoding("utf8");
		const secret = Buffer.from((await readFile(secretPath(), "utf8")).trim(), "hex");
		const nonce = randomBytes(16).toString("hex");
		const hello = await new Promise((resolve, reject) => {
			let buffer = "";
			const timer = setTimeout(() => reject(/* @__PURE__ */ new Error("handshake timed out")), 5e3);
			const onData = (chunk) => {
				buffer += chunk;
				const at = buffer.indexOf("\n");
				if (at < 0) return;
				clearTimeout(timer);
				socket.off("data", onData);
				try {
					resolve(JSON.parse(buffer.slice(0, at)));
				} catch (error) {
					reject(error);
				}
				const rest = buffer.slice(at + 1);
				if (rest) socket.unshift(rest);
			};
			socket.on("data", onData);
			socket.on("error", () => {});
			socket.write(`${JSON.stringify({
				type: "challenge",
				nonce
			})}\n`);
		});
		if (hello.type !== "hello" || !same(hello.mac, hmac(secret, nonce)) || typeof hello.nonce !== "string") {
			socket.destroy();
			return;
		}
		socket.write(`${JSON.stringify({
			type: "welcome",
			mac: hmac(secret, hello.nonce)
		})}\n`);
		const conn = new ExtensionConnection(socket, () => {
			this.log(`browser extension connected: ${conn.product ?? "?"}`);
			packagedExtensionVersion().then((version) => {
				if (version && conn.version && conn.version !== version && !conn.closed) conn.tell({
					type: "expected-version",
					version
				});
			});
			if (this.connection === conn) for (const listener of this.listeners) listener();
		});
		this.live.push(conn);
		conn.onClose(() => {
			const index = this.live.indexOf(conn);
			if (index >= 0) this.live.splice(index, 1);
			if (this.connection) for (const listener of this.listeners) listener();
		});
	}
	dispose() {
		this.disposed = true;
		clearTimeout(this.retry);
		this.attempt?.destroy();
		this.attempt = void 0;
		for (const conn of this.live.splice(0)) conn.close();
	}
};
function reg(args) {
	return new Promise((resolve) => {
		execFile("reg.exe", args, {
			windowsHide: true,
			timeout: 1e4
		}, (error) => resolve(!error));
	});
}
/**
* Make `to` match `from` in place: changed files are copied, stale ones removed.
* The folder itself never disappears, so a browser that has it loaded, or a
* folder picker showing it, keeps seeing it.
*/
async function syncTree(from, to) {
	await mkdir(to, { recursive: true });
	const wanted = /* @__PURE__ */ new Set();
	for (const entry of await readdir(from, { withFileTypes: true })) {
		wanted.add(entry.name.toLowerCase());
		const src = join(from, entry.name), dst = join(to, entry.name);
		if (entry.isDirectory()) {
			await syncTree(src, dst);
			continue;
		}
		const [a, b] = await Promise.all([readFile(src), readFile(dst).catch(() => void 0)]);
		if (!b || !a.equals(b)) await writeFile(dst, a);
	}
	for (const name of await readdir(to)) if (!wanted.has(name.toLowerCase())) await rm(join(to, name), {
		recursive: true,
		force: true
	});
}
async function extensionStatus(bridge) {
	return {
		installed: existsSync(manifestPath()) && existsSync(join(extensionDir(), "manifest.json")),
		connected: bridge.connection !== void 0,
		product: bridge.product,
		extensionDir: extensionDir(),
		extensionId: EXTENSION_ID
	};
}
/** The host exe for a helper build: named by its build hash, so an update never overwrites one a browser is running. */
async function hostExe() {
	const source = await ensureHelperExe();
	const hash = basename(dirname(source)).replace(/^helper-/, "");
	return {
		source,
		target: join(hostDir(), `browser-host-${hash}.exe`)
	};
}
/**
* Put the extension's files where the browser can load them, copy the helper
* exe in as the host, write its secret and its manifest, and register it for
* Chrome and Edge (per user, no admin rights).
*/
async function installExtension() {
	await syncTree(packageDir("extension"), extensionDir());
	await mkdir(hostDir(), { recursive: true });
	const exe = await hostExe();
	if (!existsSync(exe.target)) await copyFile(exe.source, exe.target);
	await writeFile(join(hostDir(), "host.json"), JSON.stringify({ pipe: pipeName() }));
	if (!existsSync(secretPath())) await writeFile(secretPath(), randomBytes(32).toString("hex"));
	await writeFile(manifestPath(), JSON.stringify({
		name: HOST_NAME,
		description: "DeepSeek Harness computer use: browser extension host",
		path: exe.target,
		type: "stdio",
		allowed_origins: [`chrome-extension://${EXTENSION_ID}/`]
	}, null, 2));
	for (const key of Object.values(REGISTRY_KEYS)) if (!await reg([
		"add",
		key,
		"/ve",
		"/t",
		"REG_SZ",
		"/d",
		manifestPath(),
		"/f"
	])) throw new Error(`Could not register the browser host (${key}).`);
	for (const name of await readdir(hostDir()).catch(() => [])) if (name === "browser-host.cmd" || name === "browser-host.mjs" || /^browser-host-.*\.exe$/i.test(name) && join(hostDir(), name) !== exe.target) await rm(join(hostDir(), name), { force: true }).catch(() => {});
}
/** Keep an installed host in step with this plugin version (run at startup). */
async function refreshExtensionInstall() {
	if (!existsSync(manifestPath())) return;
	const manifest = await readFile(manifestPath(), "utf8").catch(() => "");
	const exe = await hostExe();
	const extension = await treeHash(packageDir("extension"));
	const installed = await treeHash(extensionDir());
	if (!existsSync(exe.target) || !manifest.includes(JSON.stringify(exe.target).slice(1, -1)) || extension !== installed || existsSync(join(hostDir(), "browser-host.cmd"))) await installExtension();
}
async function uninstallExtension() {
	for (const key of Object.values(REGISTRY_KEYS)) await reg([
		"delete",
		key,
		"/f"
	]);
	await rm(hostDir(), {
		recursive: true,
		force: true
	});
	await rm(extensionDir(), {
		recursive: true,
		force: true
	});
}
/** Open the browser's extensions page (to load the unpacked folder) and the folder itself. */
function openExtensionPages(browserPath) {
	const page = /msedge\.exe$/i.test(browserPath ?? "") ? "edge://extensions" : "chrome://extensions";
	if (browserPath) execFile(browserPath, [page], { windowsHide: false }, () => {});
	execFile("explorer.exe", [extensionDir()], () => {});
}
//#endregion
//#region lib/types/routes.js
const STATUS_ROUTE = "/api/dsh-computer-use/status";
const PREVIEW_ROUTE = "/api/dsh-computer-use/preview";
const SCREENSHOTS_ROUTE = "/api/dsh-computer-use/screenshots";
const SCREENSHOTS_CLEAN_ROUTE = "/api/dsh-computer-use/screenshots/clean";
const SKILLS_ROUTE = "/api/dsh-computer-use/skills";
const SESSION_ROUTE = "/api/dsh-computer-use/session";
const DIAGNOSTICS_ROUTE = "/api/dsh-computer-use/diagnostics";
const UPDATE_ROUTE = "/api/dsh-computer-use/update";
const WINDOWS_ROUTE = "/api/dsh-computer-use/windows";
const EXTENSION_ROUTE = "/api/dsh-computer-use/browser-extension";
function json(res, status, body) {
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store"
	});
	res.end(JSON.stringify(body));
}
function statusRoute(helper, settings, overlay, pluginVersion = "0.0.0") {
	return async (_req, res) => {
		const s = settings();
		const compact = compactLimits({
			maxLongEdge: s.maxLongEdge,
			maxPixels: s.maxPixels,
			jpegQuality: s.jpegQuality
		});
		try {
			const displays = await helper.call("displays", {}, 3e4);
			json(res, 200, {
				ok: true,
				version: pluginVersion,
				platform: process.platform,
				helper: "ready",
				displays: displays.map((d) => ({
					...d,
					shot: describeScreenshotSize(d, {
						maxLongEdge: s.maxLongEdge,
						maxPixels: s.maxPixels
					}),
					compactShot: describeScreenshotSize(d, compact)
				})),
				controlling: overlay.controller !== void 0
			});
		} catch (error) {
			json(res, 200, {
				ok: true,
				version: pluginVersion,
				platform: process.platform,
				helper: "error",
				error: error instanceof Error ? error.message : String(error),
				displays: [],
				controlling: false
			});
		}
	};
}
/** Show the overlay for a few seconds so the user can see how it looks (skipped while an agent is controlling). */
function previewRoute(helper, settings, overlay, iconPath) {
	return async (req, res) => {
		if (req.method !== "POST") {
			json(res, 405, {
				ok: false,
				error: "POST only"
			});
			return;
		}
		if (overlay.controller !== void 0) {
			json(res, 409, {
				ok: false,
				error: "busy"
			});
			return;
		}
		const s = settings();
		const pet = s.hostWindow === "pet";
		await helper.call("overlay_show", {
			label: pet ? `${s.overlayLabel} 正在操控` : `${s.overlayLabel} 正在操控你的电脑`,
			status: pet ? "预览" : "预览 · 4 秒后消失",
			icon: iconPath,
			iconLight: iconPath.replace(/deepseek-white\.png$/, "deepseek-black.png"),
			idleMs: s.userIdleMs,
			glow: s.overlay,
			pet,
			petSize: s.petSize,
			petOpacity: s.cardOpacity
		});
		if (pet) await helper.call("pet_update", {
			thinking: "先确认表单内容，再核对提交结果。",
			steps: [
				"打开应用",
				"输入文字",
				"预览 · 4 秒后消失"
			]
		}).catch(() => {});
		setTimeout(() => {
			if (overlay.controller === void 0) helper.call("overlay_hide").catch(() => {});
		}, 4e3).unref();
		json(res, 200, { ok: true });
	};
}
/** Screenshot cache size and how much of it is orphaned. */
function screenshotsRoute(cache) {
	return async (_req, res) => {
		try {
			json(res, 200, {
				ok: true,
				...await cache.stats()
			});
		} catch (error) {
			json(res, 200, {
				ok: false,
				error: error instanceof Error ? error.message : String(error)
			});
		}
	};
}
/** Delete orphaned screenshots now. */
function screenshotsCleanRoute(cache) {
	return async (req, res) => {
		if (req.method !== "POST") {
			json(res, 405, {
				ok: false,
				error: "POST only"
			});
			return;
		}
		try {
			json(res, 200, {
				ok: true,
				...await cache.clean(),
				...await cache.stats()
			});
		} catch (error) {
			json(res, 200, {
				ok: false,
				error: error instanceof Error ? error.message : String(error)
			});
		}
	};
}
async function body(req) {
	const chunks = [];
	let size = 0;
	for await (const chunk of req) {
		size += chunk.length;
		if (size > 2e5) throw new Error("request too large");
		chunks.push(chunk);
	}
	const parsed = chunks.length === 0 ? {} : JSON.parse(Buffer.concat(chunks).toString("utf8"));
	return parsed !== null && typeof parsed === "object" ? parsed : {};
}
/** App skills for the settings page: GET lists them; POST { op: 'save' | 'delete' | 'reset', ... } changes one. */
function skillsRoute(skills) {
	return async (req, res) => {
		if (req.method === "POST") {
			const input = await body(req);
			const id = typeof input.id === "string" ? input.id : "";
			try {
				if (input.op === "delete") skills.remove(id);
				else if (input.op === "reset") skills.reset(id);
				else if (input.op === "save") skills.save({
					app: String(input.app ?? ""),
					match: String(input.match ?? "").split(/[,，]/).map((item) => item.trim()).filter(Boolean),
					summary: String(input.summary ?? ""),
					content: String(input.content ?? "")
				}, id || void 0);
				else {
					json(res, 400, {
						ok: false,
						error: "unknown op"
					});
					return;
				}
			} catch (error) {
				json(res, 200, {
					ok: false,
					error: error instanceof Error ? error.message : String(error)
				});
				return;
			}
		}
		json(res, 200, {
			ok: true,
			dir: skills.userDir,
			skills: skills.list()
		});
	};
}
/** Per-session computer-use toggle: GET ?sessionId=... reads resolved state; POST { sessionId, enabled } updates and syncs live agents. */
function sessionRoute(gate, settings, parentIdsFor, sync) {
	return async (req, res) => {
		const s = settings();
		const alwaysOn = s.sessionMode === "always";
		if (req.method === "POST") {
			const input = await body(req);
			const sessionId = typeof input.sessionId === "string" ? input.sessionId.trim() : "";
			if (sessionId === "") {
				json(res, 400, {
					ok: false,
					error: "sessionId is required"
				});
				return;
			}
			if (typeof input.enabled !== "boolean") {
				json(res, 400, {
					ok: false,
					error: "enabled must be a boolean"
				});
				return;
			}
			if (!alwaysOn) gate.set(sessionId, input.enabled);
			sync();
			json(res, 200, {
				ok: true,
				...gate.status(sessionId, {
					defaultEnabled: s.defaultSessionEnabled,
					alwaysOn,
					parentIds: parentIdsFor(sessionId)
				}),
				showPill: !alwaysOn
			});
			return;
		}
		const sessionId = (new URL(req.url ?? "/api/dsh-computer-use/session", "http://127.0.0.1").searchParams.get("sessionId") ?? "").trim();
		if (sessionId === "") {
			json(res, 400, {
				ok: false,
				error: "sessionId is required"
			});
			return;
		}
		json(res, 200, {
			ok: true,
			...gate.status(sessionId, {
				defaultEnabled: s.defaultSessionEnabled,
				alwaysOn,
				parentIds: parentIdsFor(sessionId)
			}),
			showPill: !alwaysOn
		});
	};
}
/** Export a sanitized diagnostic report (plain text by default, or JSON with ?format=json). */
function diagnosticsRoute(helper, settings, diagnostics, pluginVersion, phaseTiming, backendStats) {
	return async (req, res) => {
		const s = settings();
		let displays = [];
		let helperStatus = "ready";
		let helperError;
		try {
			displays = await helper.call("displays", {}, 15e3);
		} catch (error) {
			helperStatus = "error";
			helperError = error instanceof Error ? error.message : String(error);
		}
		const snapshot = buildDiagnosticSnapshot({
			pluginVersion,
			settings: s,
			displays,
			helperStatus,
			...helperError ? { helperError } : {},
			nativeAvailable: helper.available === true,
			recentCalls: diagnostics.recent(),
			...phaseTiming ? { phaseTiming: phaseTiming() } : {},
			...backendStats ? { backendStats: backendStats() } : {}
		});
		if (new URL(req.url ?? "/api/dsh-computer-use/diagnostics", "http://127.0.0.1").searchParams.get("format") === "json") {
			json(res, 200, {
				ok: true,
				...snapshot
			});
			return;
		}
		const text = formatDiagnosticText(snapshot);
		const stamp = snapshot.generatedAt.slice(0, 10);
		res.writeHead(200, {
			"content-type": "text/plain; charset=utf-8",
			"content-disposition": `attachment; filename="dsh-computer-use-diagnostics-${stamp}.txt"`,
			"cache-control": "no-store"
		});
		res.end(text);
	};
}
/** Check npmjs & npmmirror concurrently for a newer plugin version. */
function updateRoute(pluginVersion) {
	return async (_req, res) => {
		const result = await checkForUpdate(pluginVersion);
		json(res, 200, {
			ok: !result.error,
			...result
		});
	};
}
/** Passive read-only window list for `@窗口` composer references (never triggers overlay or focus). */
function windowsRoute(helper) {
	return async (req, res) => {
		const q = (new URL(req.url ?? "/api/dsh-computer-use/windows", "http://127.0.0.1").searchParams.get("q") ?? "").trim().toLowerCase();
		try {
			const raw = await helper.call("windows", {}, 8e3);
			json(res, 200, {
				ok: true,
				windows: (Array.isArray(raw) ? raw : []).filter((win) => !isHostWindow(win) && win.title.trim() !== "").filter((win) => q === "" || win.title.toLowerCase().includes(q) || win.exe.toLowerCase().includes(q)).slice(0, 20).map((win) => ({
					hwnd: win.hwnd,
					pid: win.pid,
					exe: win.exe,
					title: win.title,
					minimized: win.minimized,
					foreground: win.foreground === true
				}))
			});
		} catch (error) {
			json(res, 200, {
				ok: false,
				windows: [],
				error: error instanceof Error ? error.message : String(error)
			});
		}
	};
}
/** The browser extension: GET reports install and connection; POST { op: 'install' | 'open' | 'uninstall', browser?, open? }. */
function extensionRoute(bridge, browserKind) {
	return async (req, res) => {
		if (req.method === "POST") {
			const input = await body(req);
			const browser = findBrowser(input.browser === "edge" ? "edge" : input.browser === "chrome" ? "chrome" : browserKind());
			try {
				if (input.op === "install") {
					await installExtension();
					bridge.start();
					if (input.open !== false) openExtensionPages(browser?.path);
				} else if (input.op === "open") openExtensionPages(browser?.path);
				else if (input.op === "uninstall") await uninstallExtension();
				else {
					json(res, 400, {
						ok: false,
						error: "unknown op"
					});
					return;
				}
			} catch (error) {
				json(res, 200, {
					ok: false,
					error: error instanceof Error ? error.message : String(error),
					...await extensionStatus(bridge)
				});
				return;
			}
		}
		json(res, 200, {
			ok: true,
			...await extensionStatus(bridge),
			browsers: {
				chrome: Boolean(findBrowser("chrome")?.kind === "chrome"),
				edge: Boolean(findBrowser("edge")?.kind === "edge")
			}
		});
	};
}
//#endregion
//#region lib/types/screenshots.js
/**
* Screenshot cache housekeeping. Every screenshot is an image attachment in
* DeepSeek Harness's content-addressed store (<DSH_HOME>/attachments/v1/objects/<2>/<sha256>),
* which has no retention policy yet. Attachments still referenced by a session
* must stay byte-for-byte (DSH verifies their hash, and a missing one fails the
* whole turn), so only screenshots no request can need any more are removed:
* ones this plugin made that no session, archive or plugin store references
* (e.g. the session was deleted), and ones whose every occurrence in the
* session logs was offloaded (`image/offload`, see retention.ts): an offloaded
* image is sent as a text placeholder, so its bytes are never read again.
*/
const HEX = /^[0-9a-f]{64}$/;
/** Newly saved screenshots may not be in a session log yet. */
const GRACE_MS = 864e5;
/** A screenshot seen offloaded is still left alone this long after it was (last) saved. */
const OFFLOADED_MIN_AGE_MS = 12e4;
/** Places outside the session logs that can reference attachments. */
const OTHER_REFERENCE_DIRS = [
	"storages",
	"rewind-snapshots",
	"dsh-session-archive",
	"task-board"
];
const MAX_SCANNED_FILE = 67108864;
var ScreenshotCache = class {
	dshHome;
	indexFile;
	log;
	index;
	saving = Promise.resolve();
	busy = Promise.resolve();
	/** Parsed session logs keyed by path, reused while their size and mtime stay the same. */
	files = /* @__PURE__ */ new Map();
	soon;
	constructor(dshHome = process.env.DSH_HOME || join(homedir(), ".dsh"), indexFile = join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "dsh-computer-use", "screenshots.json"), log = () => {}) {
		this.dshHome = dshHome;
		this.indexFile = indexFile;
		this.log = log;
	}
	get objects() {
		return join(this.dshHome, "attachments", "v1", "objects");
	}
	path(hex) {
		return join(this.objects, hex.slice(0, 2), hex);
	}
	/** Remember a screenshot attachment ("sha256:<hex>") this plugin saved. */
	record(attachmentId) {
		const hex = attachmentId.replace(/^sha256:/, "");
		if (!HEX.test(hex)) return;
		this.load().then((index) => {
			index.set(hex, Date.now());
			this.persist();
		}).catch(() => {});
	}
	async stats() {
		return this.exclusive(async () => {
			const { candidates, orphans } = await this.classify();
			const sizes = await Promise.all([...candidates].map((hex) => this.size(hex)));
			let count = 0, bytes = 0, orphanCount = 0, orphanBytes = 0;
			[...candidates].forEach((hex, i) => {
				const size = sizes[i];
				if (size === void 0) return;
				count++;
				bytes += size;
				if (orphans.has(hex)) {
					orphanCount++;
					orphanBytes += size;
				}
			});
			return {
				count,
				bytes,
				orphans: orphanCount,
				orphanBytes
			};
		});
	}
	/** Run `clean()` once, `delayMs` after the last call (screenshots were just offloaded). */
	cleanSoon(delayMs = 18e4) {
		if (this.soon) clearTimeout(this.soon);
		this.soon = setTimeout(() => {
			this.soon = void 0;
			this.clean().catch((error) => this.log(`screenshot cleanup skipped: ${String(error)}`));
		}, delayMs);
		this.soon.unref?.();
	}
	dispose() {
		if (this.soon) clearTimeout(this.soon);
		this.soon = void 0;
	}
	/** Delete screenshots no request can need any more. */
	async clean() {
		return this.exclusive(async () => {
			const { orphans } = await this.classify();
			const index = await this.load();
			let removed = 0, bytes = 0;
			for (const hex of orphans) {
				const size = await this.size(hex);
				if (size !== void 0) try {
					const file = this.path(hex);
					await chmod(file, 438).catch(() => {});
					await unlink(file);
					removed++;
					bytes += size;
				} catch (error) {
					this.log(`screenshot cleanup: ${String(error)}`);
					continue;
				}
				index.delete(hex);
			}
			this.persist();
			await this.saving;
			if (removed > 0) this.log(`screenshot cleanup: removed ${removed} screenshots (${(bytes / 1048576).toFixed(1)} MB)`);
			return {
				removed,
				bytes
			};
		});
	}
	async classify() {
		const index = await this.load();
		const scan = await this.scan();
		let added = false;
		for (const hex of scan.ours) if (!index.has(hex)) {
			index.set(hex, 0);
			added = true;
		}
		if (added) this.persist();
		const now = Date.now();
		const candidates = new Set(index.keys());
		const orphans = /* @__PURE__ */ new Set();
		for (const [hex, savedAt] of index) {
			if (scan.referenced.has(hex)) continue;
			if ((savedAt > 0 ? now - savedAt : Infinity) < (scan.offloaded.has(hex) ? OFFLOADED_MIN_AGE_MS : GRACE_MS)) continue;
			orphans.add(hex);
		}
		return {
			candidates,
			orphans
		};
	}
	/** Every attachment id referenced anywhere DSH keeps conversation state. */
	async scan() {
		const zstd = zlib.zstdDecompressSync;
		if (typeof zstd !== "function") throw new Error("This runtime cannot read DeepSeek Harness session logs (no zstd); cleanup skipped.");
		const referenced = /* @__PURE__ */ new Set();
		const ours = /* @__PURE__ */ new Set();
		const offloaded = /* @__PURE__ */ new Set();
		const seen = /* @__PURE__ */ new Set();
		const merge = (part) => {
			for (const hex of part.referenced) referenced.add(hex);
			for (const hex of part.ours) ours.add(hex);
			for (const hex of part.offloaded) offloaded.add(hex);
		};
		const sessions = join(this.dshHome, "sessions");
		for (const file of await walk(sessions)) {
			seen.add(file);
			let info;
			try {
				info = await stat(file);
			} catch {
				continue;
			}
			const cached = this.files.get(file);
			if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
				merge(cached);
				continue;
			}
			const text = await readText(file, zstd);
			if (text === void 0) throw new Error(`Could not read ${file}; cleanup skipped to stay safe.`);
			const part = {
				referenced: /* @__PURE__ */ new Set(),
				ours: /* @__PURE__ */ new Set(),
				offloaded: /* @__PURE__ */ new Set()
			};
			collectLog(text, part.referenced, part.ours, part.offloaded);
			this.files.set(file, {
				...part,
				mtimeMs: info.mtimeMs,
				size: info.size
			});
			merge(part);
		}
		for (const file of this.files.keys()) if (!seen.has(file)) this.files.delete(file);
		for (const dir of OTHER_REFERENCE_DIRS) for (const file of await walk(join(this.dshHome, dir))) {
			const text = await readText(file, zstd);
			if (text !== void 0) collect(text, referenced, ours);
		}
		for (const hex of referenced) offloaded.delete(hex);
		return {
			referenced,
			ours,
			offloaded
		};
	}
	async size(hex) {
		try {
			return (await stat(this.path(hex))).size;
		} catch {
			return;
		}
	}
	async load() {
		if (this.index) return this.index;
		sweepTempFiles(this.indexFile);
		try {
			const raw = JSON.parse(await readFile(this.indexFile, "utf8"));
			this.index = new Map(Object.entries(raw.screenshots ?? {}).filter(([hex]) => HEX.test(hex)));
		} catch {
			this.index = /* @__PURE__ */ new Map();
		}
		return this.index;
	}
	persist() {
		const index = this.index;
		if (!index) return;
		this.saving = this.saving.then(async () => {
			await mkdir(join(this.indexFile, ".."), { recursive: true });
			await writeFileAtomic(this.indexFile, JSON.stringify({
				version: 1,
				screenshots: Object.fromEntries(index)
			}));
		}).catch((error) => this.log(`screenshot index: ${String(error)}`));
	}
	exclusive(task) {
		const run = this.busy.then(task, task);
		this.busy = run.catch(() => {});
		return run;
	}
};
/** Ids in `text`; ids of our own screenshots (tool results named screenshot.jpg) also go to `ours`. */
function collect(text, referenced, ours) {
	for (const match of text.matchAll(/sha256:([0-9a-f]{64})/g)) referenced.add(match[1]);
	for (const line of text.split("\n")) {
		if (!line.includes("\"tool/result\"") || !line.includes("\"screenshot.jpg\"")) continue;
		for (const match of line.matchAll(/"attachmentId":"sha256:([0-9a-f]{64})"[^{}]*?"name":"screenshot\.jpg"/g)) ours.add(match[1]);
	}
}
const SHA = /sha256:([0-9a-f]{64})/g;
function contentOf(event) {
	const data = event.data;
	const content = event.type === "tool/result" ? data?.message?.content : event.type === "user/message" ? data?.content : void 0;
	return Array.isArray(content) ? content : void 0;
}
/**
* Read one session log. An image occurrence (message seq, top-level image
* index) named by an `image/offload` event is offloaded; every other mention
* of an attachment, in any event, keeps it referenced. Lines that do not parse
* keep everything they mention.
*/
function collectLog(text, referenced, ours, offloaded) {
	const occurrences = /* @__PURE__ */ new Map();
	const marks = /* @__PURE__ */ new Set();
	for (const line of text.split("\n")) {
		const mentionsAttachment = line.includes("sha256:");
		if (!mentionsAttachment && !line.includes("\"image/offload\"")) continue;
		let event;
		try {
			event = JSON.parse(line);
		} catch {
			for (const match of line.matchAll(SHA)) referenced.add(match[1]);
			continue;
		}
		if (event.type === "image/offload") {
			const targets = event.data?.targets;
			if (Array.isArray(targets)) for (const target of targets) {
				if (typeof target?.seq !== "number" || !Array.isArray(target.imageIndexes)) continue;
				for (const index of target.imageIndexes) if (typeof index === "number") marks.add(`${target.seq}:${index}`);
			}
			for (const match of line.matchAll(SHA)) referenced.add(match[1]);
			continue;
		}
		if (!mentionsAttachment) continue;
		const content = contentOf(event);
		const images = [];
		const counted = /* @__PURE__ */ new Map();
		if (content !== void 0) {
			const addressable = typeof event.seq === "number";
			for (const block of content) {
				if (block?.type !== "image") continue;
				const id = String(block.attachment?.attachmentId ?? "");
				const hex = id.startsWith("sha256:") ? id.slice(7) : "";
				if (!HEX.test(hex)) {
					images.push("");
					continue;
				}
				if (event.type === "tool/result" && block.attachment?.name === "screenshot.jpg") ours.add(hex);
				if (!addressable) continue;
				images.push(block.offloaded === true ? "" : hex);
				if (block.offloaded === true) offloaded.add(hex);
				counted.set(hex, (counted.get(hex) ?? 0) + 1);
			}
			if (addressable) occurrences.set(event.seq, images);
		}
		const mentions = /* @__PURE__ */ new Map();
		for (const match of line.matchAll(SHA)) mentions.set(match[1], (mentions.get(match[1]) ?? 0) + 1);
		for (const [hex, n] of mentions) if (n > (counted.get(hex) ?? 0)) referenced.add(hex);
	}
	for (const [seq, images] of occurrences) images.forEach((hex, index) => {
		if (!HEX.test(hex)) return;
		if (marks.has(`${seq}:${index}`)) offloaded.add(hex);
		else referenced.add(hex);
	});
}
async function walk(dir) {
	const out = [];
	let entries;
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch {
		return out;
	}
	for (const entry of entries) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...await walk(full));
		else if (entry.isFile()) out.push(full);
	}
	return out;
}
const ZSTD_MAGIC = Buffer.from([
	40,
	181,
	47,
	253
]);
/** File text; zstd logs are a sequence of frames (decoded one by one). */
async function readText(file, zstd) {
	try {
		if ((await stat(file)).size > MAX_SCANNED_FILE) return "";
		const data = await readFile(file);
		if (!file.endsWith(".zstd")) return data.toString("utf8");
		return decodeFrames(data, zstd);
	} catch {
		return;
	}
}
/** Split at frame magics; when a split falls inside a frame, merge with the next piece and retry. */
function decodeFrames(data, zstd) {
	const starts = [];
	for (let i = data.indexOf(ZSTD_MAGIC); i >= 0; i = data.indexOf(ZSTD_MAGIC, i + 1)) starts.push(i);
	if (starts.length === 0) return data.length === 0 ? "" : void 0;
	const parts = [];
	let from = 0;
	while (from < starts.length) {
		let decoded;
		let to = from + 1;
		for (; to <= starts.length; to++) try {
			decoded = zstd(data.subarray(starts[from], starts[to] ?? data.length));
			break;
		} catch {}
		if (decoded === void 0) return void 0;
		parts.push(decoded);
		from = to;
	}
	return Buffer.concat(parts).toString("utf8");
}
/** Raw content of a tool result event, read without deriving (cheap pre-filter). */
function rawContent(event) {
	const message = event.data?.message;
	return Array.isArray(message?.content) ? message.content : void 0;
}
function isOurs(block) {
	return block.type === "image" && block.attachment?.name === "screenshot.jpg" && typeof block.attachment.attachmentId === "string";
}
/**
* The image/offload targets that leave only the newest `keep` of this plugin's
* retained screenshots. Image indexes count every top-level image block of the
* message, offloaded ones included, exactly as the Host's projection does.
*/
function planOffload(session, keep) {
	const none = {
		targets: [],
		attachmentIds: []
	};
	if (keep <= 0 || typeof session.eventAt !== "function" || typeof session.deriveEventMessage !== "function") return none;
	const nodes = session.surface?.nodes;
	if (nodes === void 0) return none;
	const retained = [];
	for (const seq of nodes) {
		let event;
		try {
			event = session.eventAt(seq);
		} catch {
			continue;
		}
		if (event?.type !== "tool/result") continue;
		if (!rawContent(event)?.some(isOurs)) continue;
		let content;
		try {
			content = session.deriveEventMessage(event).content;
		} catch {
			continue;
		}
		if (!Array.isArray(content)) continue;
		let index = 0;
		for (const block of content) {
			if (block?.type !== "image") continue;
			if (block.offloaded !== true && isOurs(block)) retained.push({
				seq,
				index,
				attachmentId: String(block.attachment.attachmentId)
			});
			index++;
		}
	}
	const drop = retained.slice(0, Math.max(0, retained.length - keep));
	if (drop.length === 0) return none;
	const bySeq = /* @__PURE__ */ new Map();
	for (const item of drop) {
		let list = bySeq.get(item.seq);
		if (!list) bySeq.set(item.seq, list = []);
		list.push(item.index);
	}
	return {
		targets: [...bySeq].map(([seq, imageIndexes]) => ({
			seq,
			imageIndexes: imageIndexes.sort((a, b) => a - b)
		})),
		attachmentIds: drop.map((item) => item.attachmentId)
	};
}
/**
* Offload this plugin's screenshots older than the newest `keep` in `session`.
* Returns the attachment ids offloaded (empty when nothing changed). Never throws.
*/
function offloadOldScreenshots(session, keep, log = () => {}) {
	if (!session || typeof session.append !== "function") return [];
	try {
		const plan = planOffload(session, keep);
		if (plan.targets.length === 0) return [];
		session.append("image/offload", { targets: plan.targets });
		return plan.attachmentIds;
	} catch (error) {
		log(`screenshot offload skipped: ${String(error)}`);
		return [];
	}
}
//#endregion
//#region lib/types/sessions.js
/**
* Per-session toggle for computer-use tools and system prompt guidance.
*
* Each session remembers its explicit on/off choice on disk so restarts and
* resumed sessions keep the user's decision. Subagents and forked sessions
* inherit their ancestor's choice unless overridden. New sessions without an
* explicit decision fall back to `defaultEnabled` (off by default).
*/
const MAX_ENTRIES = 500;
function defaultSessionsFile() {
	return join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "dsh-computer-use", "sessions.json");
}
/**
* Walk an agent's parent chain (nearest ancestor first), combining durable
* `session.header.parentSession` with runtime parent ownership for subagents.
*/
function parentSessionChain(agent, registry) {
	if (!agent) return [];
	const chain = [];
	const seen = /* @__PURE__ */ new Set([agent.session.id]);
	let current = agent;
	for (let depth = 0; depth < 16 && current; depth++) {
		let parentId = current.session.header?.parentSession;
		let parentAgent = parentId ? registry?.get?.(parentId) : void 0;
		if (!parentId && registry?.list && registry.isOwnedBy) {
			const currentId = current.id ?? current.session.id;
			const isOwnedBy = registry.isOwnedBy;
			const owner = registry.list().find((candidate) => candidate !== current && isOwnedBy(currentId, candidate));
			if (owner) {
				parentAgent = owner;
				parentId = owner.session.id;
			}
		}
		if (!parentId || seen.has(parentId)) break;
		seen.add(parentId);
		chain.push(parentId);
		current = parentAgent;
	}
	return chain;
}
var SessionGate = class {
	storeFile;
	log;
	entries = /* @__PURE__ */ new Map();
	saving = Promise.resolve();
	constructor(storeFile = defaultSessionsFile(), log = () => {}) {
		this.storeFile = storeFile;
		this.log = log;
		if (this.storeFile !== null) this.loadSync(this.storeFile);
	}
	/** Explicit decision stored for `sessionId`, or undefined when unset. */
	explicit(sessionId) {
		return this.entries.get(sessionId)?.enabled;
	}
	/** Effective enabled state for `sessionId`, inheriting ancestors before falling back to `defaultEnabled`. */
	isEnabled(sessionId, options = {}) {
		if (options.alwaysOn === true) return true;
		if (sessionId) {
			const own = this.entries.get(sessionId);
			if (own !== void 0) return own.enabled;
		}
		if (options.parentIds) for (const parentId of options.parentIds) {
			const inherited = this.entries.get(parentId);
			if (inherited !== void 0) return inherited.enabled;
		}
		return options.defaultEnabled === true;
	}
	/** Inspect the resolved state plus whether it came from an explicit choice or ancestor inheritance. */
	status(sessionId, options = {}) {
		if (options.alwaysOn === true) return {
			sessionId,
			enabled: true,
			explicit: false,
			inherited: false,
			defaultEnabled: true,
			alwaysOn: true
		};
		const defaultEnabled = options.defaultEnabled === true;
		const own = this.entries.get(sessionId);
		if (own !== void 0) return {
			sessionId,
			enabled: own.enabled,
			explicit: true,
			inherited: false,
			defaultEnabled,
			alwaysOn: false
		};
		if (options.parentIds) for (const parentId of options.parentIds) {
			const inherited = this.entries.get(parentId);
			if (inherited !== void 0) return {
				sessionId,
				enabled: inherited.enabled,
				explicit: false,
				inherited: true,
				defaultEnabled,
				alwaysOn: false
			};
		}
		return {
			sessionId,
			enabled: defaultEnabled,
			explicit: false,
			inherited: false,
			defaultEnabled,
			alwaysOn: false
		};
	}
	/** Persist an explicit on/off choice for `sessionId`. */
	set(sessionId, enabled) {
		const id = sessionId.trim();
		if (id === "") return;
		this.entries.set(id, {
			enabled,
			updatedAt: Date.now()
		});
		this.trim();
		this.persist();
	}
	/** Remove an explicit choice so the session falls back to inheritance / default. */
	clear(sessionId) {
		if (this.entries.delete(sessionId)) this.persist();
	}
	/** Wait for any pending write to settle (used by tests). */
	flush() {
		return this.saving;
	}
	trim() {
		if (this.entries.size <= MAX_ENTRIES) return;
		const sorted = [...this.entries.entries()].sort((a, b) => b[1].updatedAt - a[1].updatedAt);
		this.entries.clear();
		for (const [id, entry] of sorted.slice(0, MAX_ENTRIES)) this.entries.set(id, entry);
	}
	loadSync(file) {
		sweepTempFiles(file);
		try {
			const map = JSON.parse(readFileSync(file, "utf8"))?.sessions;
			if (!map || typeof map !== "object") return;
			for (const [id, value] of Object.entries(map)) if (typeof value === "boolean") this.entries.set(id, {
				enabled: value,
				updatedAt: 0
			});
			else if (value && typeof value === "object" && typeof value.enabled === "boolean") {
				const updatedAt = typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt) ? value.updatedAt : 0;
				this.entries.set(id, {
					enabled: value.enabled,
					updatedAt
				});
			}
			this.trim();
		} catch {}
	}
	persist() {
		const file = this.storeFile;
		if (file === null) return;
		const snapshot = Object.fromEntries(this.entries);
		this.saving = this.saving.then(async () => {
			await mkdir(dirname(file), { recursive: true });
			await writeFileAtomic(file, JSON.stringify({
				version: 1,
				sessions: snapshot
			}));
		}).catch((error) => this.log(`session toggle save: ${String(error)}`));
	}
};
//#endregion
//#region node_modules/.pnpm/@deepseek-ai+dsh-scope@0.2._0d6b19188928ab894325adc32e18b0b5/node_modules/@deepseek-ai/dsh-scope/lib/index.js
/**
* Shared insertion-ordered storage and effect ownership for scope-aware registries.
*
* @module @deepseek-ai/dsh-scope
*/
/**
* Insertion-ordered named entries with caller-owned duplicate diagnostics.
*
* Values are borrowed. Iterators are live within one nonempty table
* generation; draining the table detaches them from later insertions. Each
* successful insertion returns an idempotent undo for that exact entry.
*/
var NamedEntries = class {
	duplicateError;
	data = /* @__PURE__ */ new Map();
	constructor(duplicateError) {
		this.duplicateError = duplicateError;
	}
	/**
	* Insert one unique name.
	* @param name - name unique within this table.
	* @param value - borrowed value to retain.
	* @returns an idempotent undo that removes only this insertion.
	*/
	insert(name, value) {
		const data = this.data;
		if (data.has(name)) throw this.duplicateError(name);
		data.set(name, value);
		let active = true;
		return () => {
			if (!active) return;
			active = false;
			data.delete(name);
			if (data.size === 0 && this.data === data) this.data = /* @__PURE__ */ new Map();
		};
	}
	/**
	* Read one named value.
	* @param name - name to resolve.
	* @returns the retained value, or `undefined` when absent.
	*/
	get(name) {
		return this.data.get(name);
	}
	/**
	* Test one name for membership.
	* @param name - name to test.
	* @returns whether the table contains that name.
	*/
	has(name) {
		return this.data.has(name);
	}
	/**
	* Iterate live names in insertion order.
	* @returns the native live key iterator.
	*/
	keys() {
		return this.data.keys();
	}
	/**
	* Iterate live entries in insertion order.
	* @returns the native live entry iterator.
	*/
	entries() {
		return this.data.entries();
	}
	/**
	* Iterate live values in insertion order.
	* @returns the native live value iterator.
	*/
	values() {
		return this.data.values();
	}
	/**
	* Test whether this table has no entries.
	* @returns whether the table is empty.
	*/
	isEmpty() {
		return this.data.size === 0;
	}
};
/**
* Insertion-ordered anonymous entries with independent registration identity.
*
* Equal values remain separate registrations. Values are borrowed, and
* iterators are live within one nonempty table generation; draining the table
* detaches them from later appends.
*/
var AnonymousEntries = class {
	data = /* @__PURE__ */ new Map();
	/**
	* Append one independently owned value.
	* @param value - borrowed value to retain.
	* @returns an idempotent undo for this exact append.
	*/
	append(value) {
		const data = this.data;
		const key = Symbol();
		data.set(key, value);
		let active = true;
		return () => {
			if (!active) return;
			active = false;
			data.delete(key);
			if (data.size === 0 && this.data === data) this.data = /* @__PURE__ */ new Map();
		};
	}
	/**
	* Iterate live values in insertion order.
	* @returns the native live value iterator.
	*/
	values() {
		return this.data.values();
	}
	/**
	* Test whether this table has no entries.
	* @returns whether the table is empty.
	*/
	isEmpty() {
		return this.data.size === 0;
	}
};
/**
* Own the global and exact-scope layers for one registry.
*
* Reads never create scoped layers. Registrations derive both visibility and
* effect ownership from the supplied Cordis context, collect undo before
* notification, and reclaim only a completely empty aggregate layer.
*/
var ScopedLayers = class {
	createLayer;
	onChange;
	/** The eagerly constructed context-global layer. */
	global;
	scoped = /* @__PURE__ */ new Map();
	constructor(createLayer, onChange) {
		this.createLayer = createLayer;
		this.onChange = onChange;
		this.global = createLayer(void 0);
	}
	/**
	* Read an existing exact-scope overlay. Deliberately chain-blind: callers
	* addressing one scope's OWN contributions (its restrictions, its guards)
	* must not silently pick up an ancestor's — use {@link chainLayers} where
	* inheritance is the point.
	* @param scope - exact scope key; `undefined` denotes no overlay.
	* @returns the existing scoped layer, or `undefined` without creating one.
	*/
	peek(scope) {
		if (scope === void 0) return void 0;
		return this.scoped.get(scope);
	}
	/**
	* Existing overlays along the scope's parent chain ({@link scopeChainOf}),
	* farthest ancestor first and the exact scope last, so a caller layering
	* them in order gives the nearest scope the final word.
	* @param scope - viewing scope, or `undefined` for no overlays.
	* @returns the existing layers, nearest last; absent overlays are skipped.
	*/
	chainLayers(scope) {
		const layers = [];
		for (const key of scopeChainOf(scope).reverse()) {
			const layer = this.scoped.get(key);
			if (layer !== void 0) layers.push(layer);
		}
		return layers;
	}
	/**
	* Materialize global named entries followed by scope-chain shadows,
	* farthest ancestor first, so the nearest scope's entry wins a name.
	* @param scope - viewing scope, or `undefined` for the global view.
	* @param pick - select the named table from a layer.
	* @returns an insertion-ordered effective map.
	*/
	merge(scope, pick) {
		const merged = new Map(pick(this.global).entries());
		for (const layer of this.chainLayers(scope)) for (const [name, value] of pick(layer).entries()) merged.set(name, value);
		return merged;
	}
	/**
	* Attach one synchronous layer mutation to its registration context.
	* @param ctx - context that determines both scope visibility and effect ownership.
	* @param action - atomic mutation returning its synchronous undo.
	* @param options - Cordis effect label and optional change notification.
	* @returns the exact disposer returned by `ctx.effect()`.
	*/
	effect(ctx, action, options) {
		const scope = scopeOf(ctx);
		const notify = options.notify ?? true;
		return ctx.effect(function* () {
			let layer;
			let created = false;
			if (scope === void 0) layer = this.global;
			else {
				const existing = this.scoped.get(scope);
				if (existing === void 0) {
					layer = this.createLayer(scope);
					this.scoped.set(scope, layer);
					created = true;
				} else layer = existing;
			}
			let undo;
			try {
				undo = action(layer);
			} catch (error) {
				if (scope !== void 0 && created && layer.isEmpty()) this.scoped.delete(scope);
				throw error;
			}
			yield () => {
				undo();
				if (scope !== void 0 && layer.isEmpty()) this.scoped.delete(scope);
				if (notify) this.onChange();
			};
			if (notify) this.onChange();
		}.bind(this), options.label);
	}
};
/**
* Scoped-context primitive: mint a Cordis context that tags registrations with
* an opaque identity and build routing-only event carriers for that identity.
*
* @module @deepseek-ai/dsh-scope
*/
/** Context tag written by {@link createScope}. */
const kScope = Symbol("dsh.scope");
/** The key associated with each carrier. Presence distinguishes an unkeyed carrier from a non-carrier. */
const carrierKeys = /* @__PURE__ */ new WeakMap();
/**
* The enclosing scope of each key. One relation powers both directions of
* scope nesting: registration views inherit DOWN the chain (a child scope
* sees its ancestors' layers — {@link ScopedLayers}), and event admission
* extends UP it (a listener tagged with an ancestor receives events dispatched
* to a descendant key — {@link scopeTarget}).
*/
const scopeParents = /* @__PURE__ */ new WeakMap();
/**
* The chain from a key to its root ancestor.
* @param key - the starting key, or `undefined` for the empty chain.
* @returns keys nearest-first: `[key, parent, grandparent, …]`.
*/
function scopeChainOf(key) {
	const chain = [];
	for (let cursor = key; cursor !== void 0; cursor = scopeParents.get(cursor)) chain.push(cursor);
	return chain;
}
/**
* Read the nearest scope tag inherited by a context.
* @param ctx - context to inspect.
* @returns its scope key, or `undefined` for an unscoped context.
*/
function scopeOf(ctx) {
	return ctx[kScope];
}
/**
* Build an opaque receiver that preserves the base filter, admits untagged
* listeners globally, and admits tagged listeners for a matching key or any
* of its ancestors ({@link bindScopeParent}): a listener owned by an enclosing
* scope receives every descendant scope's events, which is what lets one
* standing composition observe each of the agents composed under it. A tag
* BELOW the dispatch key stays excluded — events flow up the chain, never
* down.
* @param base - subject or service whose existing Cordis filter is preserved.
* @param key - routed scope identity, or `undefined` for an unscoped subject.
* @returns a carrier whose subject remains available only through event arguments.
*/
function scopeTarget(base, key) {
	const baseFilter = base[Context.filter];
	const carrier = { [Context.filter](ctx) {
		if (baseFilter !== void 0 && !baseFilter.call(base, ctx)) return false;
		const tag = scopeOf(ctx);
		if (tag === void 0) return true;
		for (let cursor = key; cursor !== void 0; cursor = scopeParents.get(cursor)) if (cursor === tag) return true;
		return false;
	} };
	carrierKeys.set(carrier, key);
	return carrier;
}
//#endregion
//#region node_modules/.pnpm/@deepseek-ai+dsh-typert-pro_0ed6bf01f07b8aa74e2681abf2790db7/node_modules/@deepseek-ai/dsh-typert-protocol/lib/index.js
/** The one Remote failure class shared by owners, the Gateway, and consumers. */
/**
* One Remote call failure: a real Error carrying its stable code and typed
* details. Owners throw it at the failure point; the Host Gateway encodes it
* onto the wire unchanged; the Client face rebuilds an instance for the
* `RemoteResult` error branch, so `throw result.error` keeps throw semantics.
* Discrimination is always by `code`, never by instanceof.
*/
var RemoteError = class extends Error {
	code;
	details;
	/** Structural marker: cross-realm/bundle identification never uses instanceof. */
	isDSHRemoteError = true;
	/**
	* @param code - stable failure code declared in {@link RemoteErrorDetailsMap}.
	* @param message - human diagnostic carried across the wire.
	* @param details - structured payload typed by the code.
	* @param options - standard Error options (`cause` survives in-process only).
	*/
	constructor(code, message, details, options) {
		super(message, options);
		this.code = code;
		this.details = details;
		this.name = "RemoteError";
	}
};
/**
* Remote decorators and explicit Gateway bindings backed by versioned
* descriptors carried on decorated class prototypes. Strict reflection
* remains a Typert compiler responsibility.
* @module @deepseek-ai/dsh-typert-protocol
*/
const TYPERT_REMOTE_SEGMENT_PATTERN = /^[A-Za-z0-9_$.-]+$/;
/**
* Test one generated Remote name against the Connection endpoint grammar.
* @param value - namespace, method, lookup, or Context segment.
* @returns whether the value can cross the shared RPC carrier unchanged.
*/
function isTypertRemoteSegment(value) {
	return value !== "." && value !== ".." && TYPERT_REMOTE_SEGMENT_PATTERN.test(value);
}
const REMOTE_METHOD_DESCRIPTOR = "@deepseek-ai/dsh-typert-protocol/remote-methods";
/**
* Bind one visible Service field to a Cordis key and Remote namespace. A
* service that owns a Cordis Context also gives its tree `ctx.invocation`,
* `undefined` outside a Remote call, so no `TypertRemoteService` is needed for
* a Host composition to read it.
* @param service - owning Service instance, normally `this`.
* @param serviceKey - exact Cordis service key.
* @param options - optional distinct wire namespace.
* @returns a frozen, inspectable binding with no compiler-injected metadata.
*/
function bindTypertRemote(service, serviceKey, options = {}) {
	validateName("service key", serviceKey);
	const namespace = options.namespace ?? serviceKey;
	validateName("namespace", namespace);
	const ctx = Reflect.get(service, "ctx");
	if (ctx instanceof Context) provideInvocationAccessor(ctx);
	return Object.freeze({
		service,
		serviceKey,
		namespace
	});
}
/** Cordis Service base that exposes its registered name through Typert Gateway. */
var TypertRemoteService = class extends Service {
	/** Visible binding consumed by the Gateway's source-mode discovery. */
	typertRemote;
	/**
	* Register the Service and bind the same key to Typert Gateway.
	* @param ctx - owning Cordis Context.
	* @param serviceKey - exact Cordis service key and default wire namespace.
	* @param options - optional distinct wire namespace.
	*/
	constructor(ctx, serviceKey, options = {}) {
		super(ctx, serviceKey);
		this.typertRemote = bindTypertRemote(this, this.name, options);
	}
};
/**
* Make `ctx.invocation` read as `undefined` outside a Remote call instead of the
* reflect service's "cannot get property" error; a call-derived Context shadows
* the accessor with its own property. The first Remote Service constructed in a
* tree registers it on the root, where it outlives any one Service.
*/
function provideInvocationAccessor(ctx) {
	if (Object.hasOwn(ctx.root.reflect.props, "invocation")) return;
	ctx.root.accessor("invocation", { get: () => void 0 });
}
function Remote(methodExportOrOptions, context) {
	if (typeof methodExportOrOptions === "string") {
		validateName("Remote export name", methodExportOrOptions);
		return remoteDecorator({ kind: "direct" }, void 0, methodExportOrOptions);
	}
	if (typeof methodExportOrOptions === "object") {
		if (remoteOptionMode(methodExportOrOptions) !== "stream" || Reflect.ownKeys(methodExportOrOptions).length !== 1) throw new TypeError("typert-protocol: Remote options must contain exactly mode: \"stream\"");
		return remoteDecorator({ kind: "direct" }, "stream");
	}
	if (context === void 0) throw new TypeError("typert-protocol: Remote decorator context is missing");
	addMarkerInitializer(context, { kind: "direct" });
}
function remoteOptionMode(options) {
	return Reflect.get(options, "mode");
}
function remoteDecorator(invocation, mode, exportName) {
	return function(_method, context) {
		addMarkerInitializer(context, invocation, mode, exportName);
	};
}
function readRemoteMethodDescriptor(prototype) {
	const property = Object.getOwnPropertyDescriptor(prototype, REMOTE_METHOD_DESCRIPTOR);
	if (property === void 0) return void 0;
	const descriptor = property.value;
	if (descriptor === null || typeof descriptor !== "object") throw new TypeError("typert-protocol: Remote method descriptor must be an object");
	const version = Reflect.get(descriptor, "version");
	if (version !== 1) throw new TypeError(`typert-protocol: unsupported Remote method descriptor version ${String(version)}`);
	const methods = Reflect.get(descriptor, "methods");
	if (!Array.isArray(methods)) throw new TypeError("typert-protocol: Remote method descriptor methods must be an array");
	return descriptor;
}
function addMarkerInitializer(context, invocation, mode, exportName) {
	if (context.private || context.static || typeof context.name !== "string") throw new TypeError("typert-protocol: Remote decorators require a public instance method with a string name");
	const method = context.name;
	context.addInitializer(function() {
		const prototype = Object.getPrototypeOf(this);
		if (prototype === null) throw new TypeError(`typert-protocol: cannot mark Remote method "${method}" on an object without a prototype`);
		mark(prototype, method, invocation, mode, exportName);
	});
}
function mark(prototype, method, invocation, mode, exportName) {
	const descriptor = readRemoteMethodDescriptor(prototype);
	const marker = Object.freeze({
		method,
		...exportName === void 0 || exportName === method ? {} : { exportName },
		...mode === void 0 ? {} : { mode },
		invocation: Object.freeze(invocation)
	});
	const current = descriptor?.methods.find((candidate) => candidate.method === method);
	if (current !== void 0) {
		if (current.exportName === marker.exportName && current.mode === marker.mode && sameInvocation(current.invocation, invocation)) return;
		throw new Error(`typert-protocol: Remote method "${method}" has conflicting invocation markers`);
	}
	Object.defineProperty(prototype, REMOTE_METHOD_DESCRIPTOR, {
		configurable: true,
		value: Object.freeze({
			version: 1,
			methods: Object.freeze([...descriptor?.methods ?? [], marker])
		})
	});
}
function sameInvocation(left, right) {
	if (left.kind === "direct") return right.kind === "direct";
	if (right.kind === "direct") return false;
	return left.context === right.context;
}
function validateName(subject, value) {
	if (!isTypertRemoteSegment(value)) throw new TypeError(`typert-protocol: ${subject} must contain only RPC endpoint segment characters`);
}
//#endregion
//#region node_modules/.pnpm/@deepseek-ai+dsh-util-value_a1b445b943dd6f2898d88d6b9ffb1320/node_modules/@deepseek-ai/dsh-util-values/lib/index.js
/** Duplicate-install-safe JSON and immutable-value helpers. @module @deepseek-ai/dsh-util-values */
/**
* Mark an unreachable closed-union branch.
* @param value - impossible value; an unhandled typed variant fails at the call site.
* @param context - optional switch-site label included in the failure message.
* @returns never; a runtime value that escaped its type always throws.
*/
function assertNever(value, context) {
	const rendered = JSON.stringify(value) ?? String(value);
	throw new Error(`unreachable variant${context ? ` in ${context}` : ""}: ${rendered}`);
}
/** Whether a realm-owned intrinsic prototype has a native constructor matching this engine's representation. */
function hasIntrinsicConstructor$1(prototype, name) {
	const constructor = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
	if (typeof constructor !== "function") return false;
	try {
		return constructor.name === name && constructor.prototype === prototype && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(name === "Array" ? Array : Object);
	} catch {
		return false;
	}
}
/** Whether a candidate is one realm's intrinsic `Object.prototype`. */
function isIntrinsicObjectPrototype$1(value) {
	return Object.getPrototypeOf(value) === null && hasIntrinsicConstructor$1(value, "Object");
}
/** Whether an array uses one realm's intrinsic `Array.prototype`, not a subclass or forged prototype. */
function hasPlainArrayPrototype$1(value) {
	const prototype = Object.getPrototypeOf(value);
	if (!Array.isArray(prototype) || !hasIntrinsicConstructor$1(prototype, "Array")) return false;
	const objectPrototype = Object.getPrototypeOf(prototype);
	return typeof objectPrototype === "object" && objectPrototype !== null && isIntrinsicObjectPrototype$1(objectPrototype);
}
/** Whether an object is a plain or null-prototype record from any JavaScript realm. */
function hasPlainObjectPrototype(value) {
	const prototype = Object.getPrototypeOf(value);
	return prototype === null || typeof prototype === "object" && isIntrinsicObjectPrototype$1(prototype);
}
/** Return every JSON-visible object key, or reject own data JSON would discard. */
function enumerableStringKeys(value) {
	const keys = Reflect.ownKeys(value);
	if (keys.some((key) => typeof key !== "string" || !Object.prototype.propertyIsEnumerable.call(value, key))) return void 0;
	return keys;
}
/** Validate lossless JSON iteratively, optionally materializing a detached snapshot. */
function walkJsonValue(value, detach) {
	const ancestors = /* @__PURE__ */ new Set();
	let root;
	const assign = (destination, item) => {
		if (destination === void 0) return;
		if (destination.kind === "root") root = item;
		else if (destination.kind === "array") destination.target[destination.index] = item;
		else Object.defineProperty(destination.target, destination.key, {
			value: item,
			enumerable: true,
			configurable: true,
			writable: true
		});
	};
	const tasks = [{
		kind: "visit",
		value,
		...detach ? { destination: { kind: "root" } } : {}
	}];
	for (let task = tasks.pop(); task !== void 0; task = tasks.pop()) {
		if (task.kind === "leave") {
			ancestors.delete(task.source);
			continue;
		}
		if (task.kind === "array-item") {
			if (!Object.prototype.hasOwnProperty.call(task.source, task.index)) return void 0;
			tasks.push({
				kind: "visit",
				value: task.source[task.index],
				...task.target === void 0 ? {} : { destination: {
					kind: "array",
					target: task.target,
					index: task.index
				} }
			});
			continue;
		}
		if (task.kind === "object-property") {
			tasks.push({
				kind: "visit",
				value: task.source[task.key],
				...task.target === void 0 ? {} : { destination: {
					kind: "object",
					target: task.target,
					key: task.key
				} }
			});
			continue;
		}
		const current = task.value;
		if (current === null) {
			assign(task.destination, null);
			continue;
		}
		if (typeof current === "boolean" || typeof current === "string") {
			assign(task.destination, current);
			continue;
		}
		if (typeof current === "number") {
			if (!Number.isFinite(current) || Object.is(current, -0)) return void 0;
			assign(task.destination, current);
			continue;
		}
		if (typeof current !== "object") return void 0;
		if (ancestors.has(current)) return void 0;
		if (Array.isArray(current)) {
			if (!hasPlainArrayPrototype$1(current)) return void 0;
			const length = current.length;
			if (Reflect.ownKeys(current).length !== length + 1) return void 0;
			const target = detach ? [] : void 0;
			if (target !== void 0) assign(task.destination, target);
			ancestors.add(current);
			tasks.push({
				kind: "leave",
				source: current
			});
			for (let index = length - 1; index >= 0; index--) tasks.push({
				kind: "array-item",
				source: current,
				index,
				...target === void 0 ? {} : { target }
			});
			continue;
		}
		if (!hasPlainObjectPrototype(current)) return void 0;
		const keys = enumerableStringKeys(current);
		if (keys === void 0) return void 0;
		const target = detach ? {} : void 0;
		if (target !== void 0) assign(task.destination, target);
		ancestors.add(current);
		tasks.push({
			kind: "leave",
			source: current
		});
		for (let index = keys.length - 1; index >= 0; index--) {
			const key = keys[index];
			/* v8 ignore next -- the loop is bounded by the captured key count. */
			if (key === void 0) return void 0;
			tasks.push({
				kind: "object-property",
				source: current,
				key,
				...target === void 0 ? {} : { target }
			});
		}
	}
	return detach ? root : true;
}
/**
* Validate and detach lossless JSON in one read per property.
* @param value - candidate value to validate and detach.
* @returns the detached snapshot, or `undefined` when the value is not losslessly JSON-serializable.
*/
function snapshotJsonValue(value) {
	return walkJsonValue(value, true);
}
/**
* Test the same lossless JSON rules as {@link snapshotJsonValue} without detaching the value.
* @param value - candidate value to test.
* @returns whether the value survives a JSON round trip without loss.
*/
function isJsonValue(value) {
	return walkJsonValue(value, false) === true;
}
/**
* Deep-freeze an object graph in place while leaving live AbortSignal objects mutable.
* @param value - value to freeze.
* @returns the same value after every reachable enumerable child is frozen.
*/
function deepFreeze(value) {
	const seen = /* @__PURE__ */ new WeakSet();
	const pending = [{
		kind: "visit",
		node: value
	}];
	while (pending.length > 0) {
		const task = pending.pop();
		/* v8 ignore next -- the loop condition guarantees one pending task. */
		if (task === void 0) continue;
		if (task.kind === "property") {
			pending.push({
				kind: "visit",
				node: task.source[task.key]
			});
			continue;
		}
		const node = task.node;
		if (node === null || typeof node !== "object") continue;
		if (node instanceof AbortSignal) continue;
		if (seen.has(node)) continue;
		seen.add(node);
		Object.freeze(node);
		const keys = Object.keys(node);
		for (let index = keys.length - 1; index >= 0; index--) {
			const key = keys[index];
			/* v8 ignore next -- the loop is bounded by the captured key count. */
			if (key === void 0) continue;
			pending.push({
				kind: "property",
				source: node,
				key
			});
		}
	}
	return value;
}
//#endregion
//#region node_modules/.pnpm/@deepseek-ai+dsh-util-crypt_566393aaceb27aff7afe31ca52cb276c/node_modules/@deepseek-ai/dsh-util-crypto/lib/index.js
/**
* Random v4 UUID, minted from `crypto.getRandomValues`.
* @returns the UUID string.
*/
function randomUUID$1() {
	const bytes = globalThis.crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(16));
	const hex = Array.from(bytes, (byte, index) => {
		return (index === 6 ? byte & 15 | 64 : index === 8 ? byte & 63 | 128 : byte).toString(16).padStart(2, "0");
	}).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
//#endregion
//#region node_modules/.pnpm/@deepseek-ai+dsh-brand@0.2.0-rc.2_@deepseek-ai+cordis@4.0.4/node_modules/@deepseek-ai/dsh-brand/lib/index.js
/**
* Duplicate-install-safe nominal primitive helpers.
*
* A brand makes structurally identical strings or numbers non-interchangeable
* at the type level: a `SessionId` cannot be passed where a `ToolCallId` is
* expected, and an event sequence cannot be passed as a log offset. Comparison,
* logging, and serialization retain the underlying primitive behavior.
*
* This package owns no concrete domain value and keeps no runtime identity or mutable
* state, so independently installed copies produce interchangeable values.
*
* @module @deepseek-ai/dsh-brand
*/
/**
* Apply a compile-time string brand without changing the value.
* @param value - string admitted by the domain that owns the target brand.
* @returns the same string with the requested compile-time brand.
*/
function brandString(value) {
	return value;
}
//#endregion
//#region node_modules/.pnpm/@deepseek-ai+dsh-timeout@0._b8424359025b5f3ee36fc59cc7db98be/node_modules/@deepseek-ai/dsh-timeout/lib/index.js
/** Largest delay Node schedules without clamping it to one millisecond. */
const MAX_TIMER_DELAY_MS = 2147483647;
//#endregion
//#region node_modules/.pnpm/@deepseek-ai+dsh-llm@0.2.0-rc.2_@deepseek-ai+cordis@4.0.4/node_modules/@deepseek-ai/dsh-llm/lib/index.js
/**
* Detach and deep-freeze a message whose identity already exists.
* @param message - complete message, including its stable identity.
* @returns an immutable snapshot that preserves the identity.
*/
function freezeMessage(message) {
	return deepFreeze(structuredClone(message));
}
/**
* Create one identified message and freeze it before publication.
* @param input - complete role, content, and source for a new message.
* @returns an immutable message with a fresh stable identity.
*/
function createMessage(input) {
	return deepFreeze(structuredClone({
		...input,
		id: brandString(randomUUID$1())
	}));
}
/**
* Create one identified user-role message and freeze it before publication.
* @param input - complete content and source for a new user message.
* @returns an immutable user message with a fresh stable identity.
*/
function createUserMessage(input) {
	return createMessage({
		...input,
		role: "user"
	});
}
/**
* Harness error base with a stable machine-routable code and chained cause.
* Package errors extend it so tool results and replay can retain failure class.
* @module @deepseek-ai/dsh-llm/error
*/
/**
* Base class for all harness errors. Carries a `code` (stable, programmatic —
* e.g. `NO_ADAPTER`, `INVALID_ARGS`, `INVARIANT`) distinct from the
* human-readable `message`, and supports `cause` chaining via the standard
* `ErrorOptions`. `name` defaults to the subclass constructor name.
*/
var HarnessError = class extends Error {
	/** Stable machine-routable failure class (e.g. `RATE_LIMIT`); route on this, never by parsing `message`. */
	code;
	constructor(message, code, options) {
		super(message, options);
		this.code = code;
		this.name = new.target.name;
	}
};
/**
* Canonical provider-neutral code for a response that completed normally but
* carried no content blocks at all. Providers occasionally emit a degenerate
* completion (a terminal stop with zero output); adapters classify it as this
* failure instead of yielding an empty assistant message, because an empty
* message silently ends the turn with nothing for the user or the loop to act
* on. The attempt produced nothing durable, so retry policy treats it as safe
* to repeat.
*/
const EMPTY_RESPONSE_CODE = "EMPTY_RESPONSE";
new RegExp(String.raw`(?:^|[^a-z0-9])context[\s_-](?:length|window)[\s_-]` + String.raw`(?:exceed(?:ed|s)?|overflow(?:ed)?|limit[\s_-]exceeded)(?:$|[^a-z0-9])`, "i");
new RegExp(String.raw`\b(?:request|prompt|input|messages?)\s+(?:is\s+|are\s+)?` + String.raw`too\s+(?:large|long)\s+for\s+(?:(?:this|the)\s+)?` + String.raw`(?:model(?:'s)?\s+)?context(?:\s+window)?\b`, "i");
new RegExp(String.raw`\b(?:input|prompt|request|messages?)\b.{0,40}` + String.raw`\b(?:exceed(?:s|ed)?|overflows?|is\s+larger\s+than)\b.{0,40}` + String.raw`\b(?:the\s+)?(?:model(?:'s)?\s+)?context(?:\s+(?:length|window))?\b`, "i");
/**
* Provider-owned request-retry policy configuration and resolution.
*
* Adapters expose one resolved policy per registered provider route; the
* optional dsh-llm-retry plugin executes it on the agent's failed-step extension point.
*
* @module @deepseek-ai/dsh-llm/retry-policy
*/
const DEFAULT_MAX_RETRIES = 5;
const DEFAULT_INITIAL_DELAY_MS = 500;
const DEFAULT_MAX_DELAY_MS = 1e4;
const DEFAULT_JITTER_RATIO = .1;
const DEFAULT_RETRYABLE_CODES = Object.freeze([
	EMPTY_RESPONSE_CODE,
	"RATE_LIMIT",
	"SERVER",
	"TIMEOUT",
	"TRANSPORT"
]);
const backoffSchema = z.object({
	initialDelayMs: z.number().max(MAX_TIMER_DELAY_MS).default(DEFAULT_INITIAL_DELAY_MS),
	maxDelayMs: z.number().max(MAX_TIMER_DELAY_MS).default(DEFAULT_MAX_DELAY_MS),
	jitterRatio: z.number().min(0).max(1).default(DEFAULT_JITTER_RATIO)
});
const normalPolicySchema = z.object({
	mode: z.const("normal").required(),
	maxRetries: z.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_MAX_RETRIES),
	retryableCodes: z.array(z.string()).default([...DEFAULT_RETRYABLE_CODES]),
	backoff: backoffSchema
});
const alwaysPolicySchema = z.object({
	mode: z.const("always").required(),
	backoff: backoffSchema
});
z.union([normalPolicySchema, alwaysPolicySchema]);
const NORMAL_POLICY_KEYS = /* @__PURE__ */ new Set([
	"mode",
	"maxRetries",
	"retryableCodes",
	"backoff"
]);
const ALWAYS_POLICY_KEYS = /* @__PURE__ */ new Set([
	"mode",
	"maxRetries",
	"retryableCodes",
	"backoff"
]);
const BACKOFF_KEYS = /* @__PURE__ */ new Set([
	"initialDelayMs",
	"maxDelayMs",
	"jitterRatio"
]);
function validateKeys(value, allowed, path) {
	for (const key of Object.keys(value)) if (!allowed.has(key)) throw new Error(`${path}: unknown key "${key}"`);
}
function resolveBackoff(config, path) {
	if (config !== void 0) validateKeys(config, BACKOFF_KEYS, path);
	const initialDelayMs = config?.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS;
	const maxDelayMs = config?.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
	const jitterRatio = config?.jitterRatio ?? DEFAULT_JITTER_RATIO;
	if (!Number.isFinite(initialDelayMs) || initialDelayMs <= 0 || initialDelayMs > 2147483647) throw new Error(`${path}.initialDelayMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`);
	if (!Number.isFinite(maxDelayMs) || maxDelayMs <= 0 || maxDelayMs > 2147483647) throw new Error(`${path}.maxDelayMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`);
	if (initialDelayMs > maxDelayMs) throw new Error(`${path}.initialDelayMs must be less than or equal to maxDelayMs`);
	if (!Number.isFinite(jitterRatio) || jitterRatio < 0 || jitterRatio > 1) throw new Error(`${path}.jitterRatio must be between 0 and 1`);
	return Object.freeze({
		initialDelayMs,
		maxDelayMs,
		jitterRatio
	});
}
/**
* Validate, default, and detach one provider-owned retry policy.
* @param config - optional provider configuration; omission selects normal defaults.
* @param path - diagnostic path naming the provider config that owns the value.
* @returns an immutable policy safe to capture in provider registration state.
*/
function resolveRetryPolicy(config, path) {
	if (config === void 0) return Object.freeze({
		mode: "normal",
		maxRetries: DEFAULT_MAX_RETRIES,
		retryableCodes: DEFAULT_RETRYABLE_CODES,
		...resolveBackoff(void 0, `${path}.backoff`)
	});
	switch (config.mode) {
		case "normal": {
			validateKeys(config, NORMAL_POLICY_KEYS, path);
			const maxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
			const retryableCodes = config.retryableCodes ?? [...DEFAULT_RETRYABLE_CODES];
			if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) throw new Error(`${path}.maxRetries must be a non-negative safe integer`);
			if (retryableCodes.length === 0) throw new Error(`${path}.retryableCodes must not be empty`);
			if (retryableCodes.some((code) => typeof code !== "string" || code.length === 0)) throw new Error(`${path}.retryableCodes must contain only non-empty strings`);
			if (new Set(retryableCodes).size !== retryableCodes.length) throw new Error(`${path}.retryableCodes must not contain duplicates`);
			return Object.freeze({
				mode: "normal",
				maxRetries,
				retryableCodes: Object.freeze([...retryableCodes]),
				...resolveBackoff(config.backoff, `${path}.backoff`)
			});
		}
		case "always":
			validateKeys(config, ALWAYS_POLICY_KEYS, path);
			return Object.freeze({
				mode: "always",
				...resolveBackoff(config.backoff, `${path}.backoff`)
			});
		default: throw new Error(`${path}.mode must be "normal" or "always"`);
	}
}
/**
* Field-wise equality over {@link LlmCallConfig} — the comparison a caller
* runs to decide whether a proposed configuration is a real change (worth a
* logged header snapshot) or the held one restated.
* @param a - one configuration.
* @param b - the other.
* @returns whether every field (including the `stop` list, element-wise) matches.
*/
function callConfigEquals(a, b) {
	if (a.provider !== b.provider || a.model !== b.model || a.reasoningEffort !== b.reasoningEffort || a.temperature !== b.temperature || a.maxTokens !== b.maxTokens) return false;
	if (a.stop === void 0 || b.stop === void 0) return a.stop === b.stop;
	return a.stop.length === b.stop.length && a.stop.every((s, i) => s === b.stop?.[i]);
}
/**
* Normalization for values thrown by a final LLM adapter boundary.
*
* @module @deepseek-ai/dsh-llm/adapter-failure
*/
/**
* Detach serializable provider facts from a value thrown by an adapter.
* @param value - arbitrary value thrown during adapter dispatch or iteration.
* @returns immutable provider-neutral facts suitable for a terminal finish chunk.
* @internal
*/
function normalizeLlmFailure(value) {
	const error = value instanceof Error ? value : new HarnessError(thrownMessage(value), "UNKNOWN", { cause: value });
	const carried = ownFailureSnapshot(error);
	if (carried !== void 0 && carried.code === ownErrorCode(error)) return carried;
	return Object.freeze({
		message: errorMessage$1(error),
		code: harnessErrorCode(error)
	});
}
/** Render a non-Error throw without letting hostile coercion escape normalization. */
function thrownMessage(value) {
	try {
		const message = String(value);
		return message.length > 0 ? message : "LLM adapter failed";
	} catch (_hostileThrownValue) {
		return "LLM adapter failed";
	}
}
/** Read a foreign error's own data-backed `code` without invoking accessors. */
function ownErrorCode(error) {
	try {
		const descriptor = Object.getOwnPropertyDescriptor(error, "code");
		return descriptor !== void 0 && "value" in descriptor ? descriptor.value : void 0;
	} catch (_sdkPropertyTrap) {
		return;
	}
}
/** Snapshot an own data property without invoking an SDK-defined accessor. */
function ownFailureSnapshot(error) {
	try {
		const descriptor = Object.getOwnPropertyDescriptor(error, "failure");
		return descriptor !== void 0 && "value" in descriptor ? failureSnapshot(descriptor.value) : void 0;
	} catch (_sdkPropertyTrap) {
		return;
	}
}
/** Validate and detach an arbitrary serializable failure payload. */
function failureSnapshot(value) {
	if (typeof value !== "object" || value === null) return void 0;
	try {
		const candidate = value;
		const message = candidate.message;
		const code = candidate.code;
		const status = candidate.status;
		const providerRetryAfterMs = candidate.providerRetryAfterMs;
		const requestId = candidate.requestId;
		const offloadImages = candidate.offloadImages;
		if (typeof message !== "string" || message.length === 0 || typeof code !== "string" || code.length === 0 || status !== void 0 && (!Number.isInteger(status) || status < 100 || status > 599) || providerRetryAfterMs !== void 0 && (!Number.isFinite(providerRetryAfterMs) || providerRetryAfterMs <= 0) || requestId !== void 0 && (typeof requestId !== "string" || requestId.length === 0) || offloadImages !== void 0 && (!Number.isSafeInteger(offloadImages) || offloadImages <= 0)) return void 0;
		return Object.freeze({
			message,
			code,
			...status === void 0 ? {} : { status },
			...providerRetryAfterMs === void 0 ? {} : { providerRetryAfterMs },
			...requestId === void 0 ? {} : { requestId },
			...offloadImages === void 0 ? {} : { offloadImages }
		});
	} catch (_sdkFailureGetter) {
		return;
	}
}
/** Read an SDK error message without letting an accessor replace the primary failure. */
function errorMessage$1(error) {
	try {
		const message = error.message;
		if (typeof message === "string" && message.length > 0) return message;
	} catch (_sdkMessageGetter) {}
	return "LLM adapter failed";
}
/** Trust only Harness-owned codes; third-party SDK codes are not our taxonomy. */
function harnessErrorCode(error) {
	return error instanceof HarnessError ? error.code : "UNKNOWN";
}
function quoted(value) {
	return JSON.stringify(value);
}
/**
* Stable text shown to a model that cannot accept one durable image reference.
* @param ref - durable normalized attachment omitted from the request.
* @returns deterministic text-only placeholder.
*/
function textOnlyImageText(ref) {
	return `[image omitted because this model accepts text only; attachment sha256:${String(ref.attachmentId).slice(7, 15)}]`;
}
/**
* True when typed model content contains an image block. This is the one image
* walk shared by every image policy (capability gating, text-only
* serialization, compaction survey), so a consumer cannot silently diverge.
* @param content - typed model content blocks.
* @returns whether any block is an image.
*/
function contentHasImage(content) {
	return content.some((block) => block.type === "image");
}
/**
* True when typed model content contains a file block.
* Reads current content on every call without retaining scan results.
* @param content - typed model content blocks.
* @returns whether any block is a file.
*/
function contentHasFile(content) {
	for (const block of content) if (block.type === "file") return true;
	return false;
}
/**
* Stable model-facing handle for one durable file reference: the address of
* the verbatim stored copy and the instruction to read it on demand. This is
* the only representation a provider ever receives for a file.
* @param ref - durable verbatim file reference.
* @param readonlyPath - execution-world path of the stored copy, when resolvable.
* @returns deterministic handle text naming the file, its size, and its address.
*/
function fileHandleText(ref, readonlyPath) {
	const digest = String(ref.attachmentId).slice(7, 15);
	const identity = `File ${quoted(ref.name)} (${ref.bytes} bytes, sha256:${digest})`;
	if (readonlyPath === void 0) return `[${identity} was uploaded, but the current execution environment cannot access a readable path. Report that limitation if its contents are needed; do not claim to have read it.]`;
	return `[${identity}: verbatim read-only copy saved at ${quoted(readonlyPath)}. Read that path with your file tools when its contents are needed; copy it to a writable location before modifying it. When delegating file work, include this saved path in the delegation prompt; only subagents sharing this execution environment can read it.]`;
}
/** Replace every file occurrence with handle text. */
function replaceFilesWithHandles(blocks, resolvePath) {
	let next;
	for (const [index, block] of blocks.entries()) {
		if (block.type === "file") {
			next ??= blocks.slice(0, index);
			next.push({
				type: "text",
				text: fileHandleText(block.attachment, resolvePath(block.attachment))
			});
			continue;
		}
		next?.push(block);
	}
	return next ?? blocks;
}
function projectFilesToText(messages, resolvePath) {
	if (!messages.some((message) => contentHasFile(message.content))) return messages;
	return messages.map((message) => {
		const content = replaceFilesWithHandles(message.content, resolvePath);
		return content === message.content ? message : {
			...message,
			content
		};
	});
}
/** Replace every image occurrence for a text-only model. */
function replaceImagesForTextModel(blocks) {
	let next;
	for (const [index, block] of blocks.entries()) {
		if (block.type === "image") {
			next ??= blocks.slice(0, index);
			next.push({
				type: "text",
				text: textOnlyImageText(block.attachment)
			});
			continue;
		}
		next?.push(block);
	}
	return next ?? blocks;
}
function projectImagesForTextModel(messages) {
	if (!messages.some((message) => contentHasImage(message.content))) return messages;
	return messages.map((message) => {
		const content = replaceImagesForTextModel(message.content);
		return content === message.content ? message : {
			...message,
			content
		};
	});
}
function withoutDeveloperMessages(messages) {
	const retained = messages.filter((message) => message.role !== "developer");
	return retained.length === messages.length ? messages : retained;
}
function toolDeclarations(tools, mode, history) {
	const declarations = new Map(history.tools.map((tool) => [tool.name, tool]));
	for (const update of history.updates) for (const tool of update.additions) if (!declarations.has(tool.name)) declarations.set(tool.name, {
		...tool,
		deferLoading: true
	});
	switch (mode) {
		case "in-history": return declarations;
		case "addition-only": {
			const activeNames = new Set(tools?.map((tool) => tool.name));
			for (const name of declarations.keys()) if (!activeNames.has(name)) declarations.delete(name);
			return declarations;
		}
		/* v8 ignore next 2 -- closed-union exhaustiveness guard */
		default: return assertNever(mode);
	}
}
/**
* Construct provider declarations from session-folded history without changing logged active tools.
* Unsupported routes and incomplete history use current declarations without developer updates.
* Explicitly deferred baseline tools become available only after their first retained addition.
* @param messages - complete request inputs, or the prefix selected for an auxiliary call.
* @param tools - currently active tool schemas.
* @param toolUpdate - the resolved route's update mode.
* @param history - immutable state folded from committed headers and developer messages.
* @returns provider declarations and the corresponding filtered history.
*/
function projectToolUpdates(messages, tools, toolUpdate, history) {
	if (toolUpdate === void 0) {
		let immediateTools = tools;
		if (tools?.some((tool) => tool.deferLoading === true)) immediateTools = tools.map(({ deferLoading: _loading, ...tool }) => tool);
		return {
			messages: withoutDeveloperMessages(messages),
			tools: immediateTools
		};
	}
	if (history === void 0) return {
		messages: withoutDeveloperMessages(messages),
		tools
	};
	const messageIds = new Set(messages.flatMap((message) => message.role === "developer" ? [message.id] : []));
	if (history.updates.some((update) => !messageIds.has(update.messageId))) return {
		messages: withoutDeveloperMessages(messages),
		tools
	};
	const declarations = toolDeclarations(tools, toolUpdate, history);
	const updateIds = new Set(history.updates.map((update) => update.messageId));
	const offered = new Set(history.tools.filter((tool) => !tool.deferLoading).map((tool) => tool.name));
	const projectedMessages = [];
	for (const message of messages) {
		if (message.role !== "developer") {
			projectedMessages.push(message);
			continue;
		}
		if (!updateIds.has(message.id)) continue;
		const content = message.content.filter((block) => {
			switch (block.type) {
				case "tool-addition":
					if (!declarations.has(block.toolName) || offered.has(block.toolName)) return false;
					offered.add(block.toolName);
					return true;
				case "tool-removal":
					if (toolUpdate !== "in-history") return false;
					return offered.delete(block.toolName);
				default: return true;
			}
		});
		if (content.length === 0) continue;
		if (content.length === message.content.length) projectedMessages.push(message);
		else projectedMessages.push({
			...message,
			content
		});
	}
	return {
		messages: projectedMessages.length === messages.length && projectedMessages.every((message, index) => message === messages[index]) ? messages : projectedMessages,
		tools: [...declarations.values()]
	};
}
/**
* Centralize the non-secret product identity every provider request sends as `User-Agent`, keeping
* adapters from drifting. See
* `.agents/notes/implemented/architecture/2026-06-21-mandatory-app-attribution-headers.md`.
*
* App-attribution vocabulary for provider requests.
* @module @deepseek-ai/dsh-llm/attribution
*/
const { version } = createRequire(import.meta.url)("../package.json");
/**
* LLM service: adapter registry with a waterfall-interceptable streaming call
* API. Exports the `LlmRuntime` default, the abstract `LlmAdapter` for
* provider backends, and `BlockAssembler` for chunk assembly.
*
* @module @deepseek-ai/dsh-llm
*/
var __runInitializers = function(thisArg, initializers, value) {
	var useValue = arguments.length > 2;
	for (var i = 0; i < initializers.length; i++) value = useValue ? initializers[i].call(thisArg, value) : initializers[i].call(thisArg);
	return useValue ? value : void 0;
};
var __esDecorate = function(ctor, descriptorIn, decorators, contextIn, initializers, extraInitializers) {
	function accept(f) {
		if (f !== void 0 && typeof f !== "function") throw new TypeError("Function expected");
		return f;
	}
	var kind = contextIn.kind, key = kind === "getter" ? "get" : kind === "setter" ? "set" : "value";
	var target = !descriptorIn && ctor ? contextIn["static"] ? ctor : ctor.prototype : null;
	var descriptor = descriptorIn || (target ? Object.getOwnPropertyDescriptor(target, contextIn.name) : {});
	var _, done = false;
	for (var i = decorators.length - 1; i >= 0; i--) {
		var context = {};
		for (var p in contextIn) context[p] = p === "access" ? {} : contextIn[p];
		for (var p in contextIn.access) context.access[p] = contextIn.access[p];
		context.addInitializer = function(f) {
			if (done) throw new TypeError("Cannot add initializers after decoration has completed");
			extraInitializers.push(accept(f || null));
		};
		var result = (0, decorators[i])(kind === "accessor" ? {
			get: descriptor.get,
			set: descriptor.set
		} : descriptor[key], context);
		if (kind === "accessor") {
			if (result === void 0) continue;
			if (result === null || typeof result !== "object") throw new TypeError("Object expected");
			if (_ = accept(result.get)) descriptor.get = _;
			if (_ = accept(result.set)) descriptor.set = _;
			if (_ = accept(result.init)) initializers.unshift(_);
		} else if (_ = accept(result)) if (kind === "field") initializers.unshift(_);
		else descriptor[key] = _;
	}
	if (target) Object.defineProperty(target, contextIn.name, descriptor);
	done = true;
};
/**
* Typed error for LLM-related failures. Extends {@link HarnessError}, so the
* `code` string (e.g. `AUTH`, `RATE_LIMIT`, `NO_ADAPTER`) is shared taxonomy.
*/
var LlmError = class extends HarnessError {
	/** Serializable facts retained beside this live Error. */
	failure;
	/**
	* @param message - non-empty human-readable failure summary.
	* @param code - non-empty stable provider-neutral machine code.
	* @param options - optional cause and validated serializable provider facts.
	*/
	constructor(message, code, options) {
		if (typeof message !== "string" || message.length === 0) throw new Error("LlmError message must be a non-empty string");
		if (typeof code !== "string" || code.length === 0) throw new Error("LlmError code must be a non-empty string");
		if (options?.status !== void 0 && (!Number.isInteger(options.status) || options.status < 100 || options.status > 599)) throw new Error("LlmError status must be an integer from 100 through 599");
		if (options?.providerRetryAfterMs !== void 0 && (!Number.isFinite(options.providerRetryAfterMs) || options.providerRetryAfterMs <= 0)) throw new Error("LlmError providerRetryAfterMs must be a positive finite number");
		if (options?.requestId !== void 0 && (typeof options.requestId !== "string" || options.requestId.length === 0)) throw new Error("LlmError requestId must be a non-empty string");
		super(message, code, options);
		this.name = "LlmError";
		this.failure = Object.freeze({
			message,
			code,
			...options?.status === void 0 ? {} : { status: options.status },
			...options?.providerRetryAfterMs === void 0 ? {} : { providerRetryAfterMs: options.providerRetryAfterMs },
			...options?.requestId === void 0 ? {} : { requestId: options.requestId },
			...options?.offloadImages === void 0 ? {} : { offloadImages: options.offloadImages }
		});
	}
};
(() => {
	let _classSuper = TypertRemoteService;
	let _instanceExtraInitializers = [];
	let _listProviders_decorators;
	let _listConfigurableProviders_decorators;
	let _remoteDiscoverModels_decorators;
	return class LlmRuntime extends _classSuper {
		static {
			const _metadata = typeof Symbol === "function" && Symbol.metadata ? Object.create(_classSuper[Symbol.metadata] ?? null) : void 0;
			_listProviders_decorators = [Remote];
			_listConfigurableProviders_decorators = [Remote];
			_remoteDiscoverModels_decorators = [Remote("discoverModels")];
			__esDecorate(this, null, _listProviders_decorators, {
				kind: "method",
				name: "listProviders",
				static: false,
				private: false,
				access: {
					has: (obj) => "listProviders" in obj,
					get: (obj) => obj.listProviders
				},
				metadata: _metadata
			}, null, _instanceExtraInitializers);
			__esDecorate(this, null, _listConfigurableProviders_decorators, {
				kind: "method",
				name: "listConfigurableProviders",
				static: false,
				private: false,
				access: {
					has: (obj) => "listConfigurableProviders" in obj,
					get: (obj) => obj.listConfigurableProviders
				},
				metadata: _metadata
			}, null, _instanceExtraInitializers);
			__esDecorate(this, null, _remoteDiscoverModels_decorators, {
				kind: "method",
				name: "remoteDiscoverModels",
				static: false,
				private: false,
				access: {
					has: (obj) => "remoteDiscoverModels" in obj,
					get: (obj) => obj.remoteDiscoverModels
				},
				metadata: _metadata
			}, null, _instanceExtraInitializers);
			if (_metadata) Object.defineProperty(this, Symbol.metadata, {
				enumerable: true,
				configurable: true,
				writable: true,
				value: _metadata
			});
		}
		adapters = (__runInitializers(this, _instanceExtraInitializers), /* @__PURE__ */ new Map());
		directory = /* @__PURE__ */ new Map();
		discoveries = /* @__PURE__ */ new Map();
		constructor(ctx) {
			super(ctx, "llm");
		}
		/** Notify topology observers without letting one broken listener veto the commit. */
		emitAdaptersUpdated() {
			let invariantFailure;
			for (const listener of this.ctx.events.dispatch("emit", ["llm/adapters-updated"])) try {
				const returned = listener();
				if (returned != null && typeof returned.then === "function") Promise.resolve(returned).then(void 0, (error) => {
					this.warnAdaptersListenerFailure(error);
				});
			} catch (error) {
				if (error?.code === "INVARIANT") {
					invariantFailure ??= error;
					continue;
				}
				this.warnAdaptersListenerFailure(error);
			}
			if (invariantFailure !== void 0) throw invariantFailure;
		}
		/** Contained-listener diagnostic shared by the sync and async failure paths. */
		warnAdaptersListenerFailure(error) {
			this.ctx.logger.warn("llm: an llm/adapters-updated listener failed");
			this.ctx.logger.warn(error);
		}
		/**
		* Register an adapter for the given provider routes. Throws `LlmError` with code
		* `DUPLICATE_ADAPTER` if any provider already has an adapter (all-or-nothing).
		* Disposed with the fiber.
		* @param providers - every provider route this adapter should serve.
		* @param adapter - the adapter that streams calls for those providers.
		* @returns the disposer, carrying {@link AdapterRegistrationHandle.replace}.
		*/
		registerAdapter(providers, adapter) {
			const owned = /* @__PURE__ */ new Set();
			let released = false;
			const dispose = this.ctx.effect(function* () {
				if (providers.length === 0) throw new LlmError("an adapter must register at least one provider", "INVALID_ADAPTER");
				this.commitRoutes(owned, this.prepareRoutes(providers, adapter, owned));
				yield () => {
					released = true;
					for (const provider of owned) this.adapters.delete(provider);
					owned.clear();
					this.emitAdaptersUpdated();
				};
			}.bind(this), "llm.registerAdapter()");
			const handle = (() => void dispose());
			handle.replace = (next) => {
				if (released) throw new LlmError("a disposed adapter registration cannot replace its routes", "REGISTRATION_DISPOSED");
				this.commitRoutes(owned, this.prepareRoutes(next, adapter, owned));
			};
			return handle;
		}
		/**
		* Validate one candidate route set for `adapter`, treating routes this
		* registration already holds as available. Nothing is mutated: a rejected
		* candidate leaves the registry exactly as it was.
		*/
		prepareRoutes(providers, adapter, owned) {
			const unique = /* @__PURE__ */ new Set();
			const registrations = [];
			for (const provider of providers) {
				if (provider.length === 0) throw new LlmError("adapter provider names must be non-empty", "INVALID_ADAPTER");
				if (unique.has(provider) || this.adapters.has(provider) && !owned.has(provider)) throw new LlmError(`an adapter for provider "${provider}" is already registered`, "DUPLICATE_ADAPTER");
				const info = adapter.providerInfo(provider);
				if (typeof info.id !== "string" || info.id !== provider || typeof info.name !== "string" || info.name.length === 0) throw new LlmError(`adapter metadata for provider "${provider}" must preserve its id and have a non-empty name`, "INVALID_ADAPTER");
				unique.add(provider);
				const retryPolicy = adapter.providerRetryPolicy(provider) ?? resolveRetryPolicy(void 0, `llm: provider "${provider}" retryPolicy`);
				registrations.push({
					adapter,
					provider: {
						id: info.id,
						name: info.name
					},
					retryPolicy
				});
			}
			return registrations;
		}
		/**
		* Swap this registration's routes for the prepared ones in one synchronous
		* section, so no observer can see the registry between the release and the
		* re-registration. The route set's one mutation point is also where
		* `llm/adapters-updated` is published, so a `replace` announces itself
		* exactly like a first registration.
		*/
		commitRoutes(owned, registrations) {
			for (const provider of owned) this.adapters.delete(provider);
			owned.clear();
			for (const registration of registrations) {
				this.adapters.set(registration.provider.id, registration);
				owned.add(registration.provider.id);
			}
			this.emitAdaptersUpdated();
		}
		/**
		* Describe provider routes with a registered adapter.
		* @returns detached provider metadata in registration order.
		*/
		listProviders() {
			return [...this.adapters.values()].map(({ provider }) => ({ ...provider }));
		}
		/**
		* Declare provider routes an adapter plugin can activate through
		* configuration. Registration is all-or-nothing: an empty list, invalid
		* entry, or a provider already declared by any registration throws
		* `LlmError` without registering the rest. Disposed with the fiber.
		* @param entries - every configurable provider this plugin owns.
		* @returns a handle that withdraws all of them, and can atomically replace them.
		*/
		registerConfigurableProviders(entries) {
			let held = [];
			let disposed = false;
			/**
			* Validate a candidate set in full against everything this registration
			* does not already hold, then publish it. Nothing is written until the
			* whole set passes, so a refused candidate leaves the current entries in
			* place — the property that makes `replace` a swap rather than a
			* delete-then-add that can strand the directory empty.
			*/
			const commit = (candidates) => {
				const detached = [];
				const own = new Set(held.map((entry) => entry.provider));
				for (const entry of candidates) {
					if (entry.provider.length === 0 || entry.displayName.length === 0 || entry.settingsNs.length === 0) throw new LlmError("configurable providers need a non-empty provider, displayName, and settingsNs", "INVALID_DIRECTORY");
					if (entry.settingsPath.some((segment) => segment.length === 0)) throw new LlmError(`configurable provider "${entry.provider}" has an empty settingsPath segment`, "INVALID_DIRECTORY");
					if (this.directory.has(entry.provider) && !own.has(entry.provider) || detached.some((seen) => seen.provider === entry.provider)) throw new LlmError(`configurable provider "${entry.provider}" is already declared`, "DUPLICATE_DIRECTORY");
					detached.push({
						...entry,
						settingsPath: [...entry.settingsPath]
					});
				}
				for (const entry of held) this.directory.delete(entry.provider);
				for (const entry of detached) this.directory.set(entry.provider, entry);
				held = detached;
				this.emitAdaptersUpdated();
			};
			const dispose = this.ctx.effect(function* () {
				if (entries.length === 0) throw new LlmError("a configurable-provider registration must declare at least one provider", "INVALID_DIRECTORY");
				commit(entries);
				yield () => {
					disposed = true;
					for (const entry of held) this.directory.delete(entry.provider);
					held = [];
					this.emitAdaptersUpdated();
				};
			}.bind(this), "llm.registerConfigurableProviders()");
			const handle = (() => void dispose());
			handle.replace = (next) => {
				if (disposed) throw new LlmError("this configurable-provider registration was disposed", "REGISTRATION_DISPOSED");
				commit(next);
			};
			return handle;
		}
		/**
		* List every declared configurable provider, registered or dormant.
		* @returns detached directory entries in declaration order.
		*/
		listConfigurableProviders() {
			return [...this.directory.values()].map((entry) => ({
				...entry,
				settingsPath: [...entry.settingsPath]
			}));
		}
		/**
		* Offer to interrogate provider endpoints on behalf of the settings
		* namespace this plugin owns. The namespace is the key because that is what
		* a configuration surface already holds from the configurable-provider
		* directory, and because a provider being *added* has no route to name yet.
		* Disposed with the fiber.
		* @param settingsNs - the namespace whose profiles this discovery serves.
		* @param discover - interrogates one endpoint and must honor the supplied signal.
		* @returns the disposer that withdraws the offer.
		*/
		registerModelDiscovery(settingsNs, discover) {
			const dispose = this.ctx.effect(function* () {
				if (settingsNs.length === 0) throw new LlmError("model discovery needs a non-empty settings namespace", "INVALID_DISCOVERY");
				if (this.discoveries.has(settingsNs)) throw new LlmError(`model discovery for "${settingsNs}" is already registered`, "DUPLICATE_DISCOVERY");
				this.discoveries.set(settingsNs, discover);
				yield () => {
					this.discoveries.delete(settingsNs);
				};
			}.bind(this), "llm.registerModelDiscovery()");
			return () => void dispose();
		}
		/**
		* Interrogate one provider endpoint for the models it advertises. The
		* request describes a draft, not a stored route, so nothing here reads or
		* writes settings or credentials — the caller owns both, and the reply is
		* candidate metadata a surface may offer for adoption.
		* @param settingsNs - namespace whose registered discovery serves this draft.
		* @param request - the endpoint, protocol, and one-shot credential to use.
		* @param signal - caller cancellation.
		* @returns the advertised models, deduplicated in endpoint order.
		*/
		async discoverModels(settingsNs, request, signal) {
			const discover = this.discoveries.get(settingsNs);
			if (discover === void 0) throw new LlmError(`no model discovery is registered for "${settingsNs}"`, "NO_DISCOVERY");
			if ((request.provider ?? "").length === 0 && (request.baseURL ?? "").length === 0) throw new LlmError("model discovery needs a provider route or a baseURL", "INVALID_DISCOVERY");
			const discovered = signal === void 0 ? await discover(request) : await discover(request, signal);
			const seen = /* @__PURE__ */ new Set();
			const models = [];
			for (const model of discovered) {
				if (typeof model.id !== "string" || model.id.length === 0 || seen.has(model.id)) continue;
				seen.add(model.id);
				models.push({
					id: model.id,
					...model.name === void 0 ? {} : { name: model.name },
					...model.contextWindow === void 0 ? {} : { contextWindow: model.contextWindow },
					...model.maxTokens === void 0 ? {} : { maxTokens: model.maxTokens },
					...model.inputModalities === void 0 ? {} : { inputModalities: [...model.inputModalities] }
				});
			}
			return models;
		}
		/**
		* Remote adapter for one draft provider interrogation.
		* @param settingsNs - namespace whose registered discovery serves this draft.
		* @param request - endpoint, protocol, and one-shot credential to use.
		* @param signal - caller cancellation supplied by the Remote carrier.
		* @returns advertised models in endpoint order.
		* @throws RemoteError with `llm/model-discovery-rejected` when discovery refuses or fails.
		*/
		async remoteDiscoverModels(settingsNs, request, signal) {
			try {
				return await this.discoverModels(settingsNs, request, signal);
			} catch (error) {
				throw new RemoteError("llm/model-discovery-rejected", error instanceof Error ? error.message : String(error), {
					settingsNs,
					...request.baseURL === void 0 ? {} : { baseURL: request.baseURL }
				}, { cause: error });
			}
		}
		/**
		* Resolve the retry policy captured when one provider route was registered.
		* @param provider - registered provider route to inspect.
		* @returns the provider-owned policy, with normal defaults already resolved.
		*/
		providerRetryPolicy(provider) {
			return this.registration(provider).retryPolicy;
		}
		/**
		* Resolve provider-side request-image pricing for one exact route, or
		* `undefined` when the provider is unregistered or declares none. Unknown
		* providers degrade to `undefined` rather than throwing because callers
		* price durable history whose route may no longer be mounted.
		* @param provider - provider route named by a request header.
		* @param model - exact model id named by the same header.
		* @returns the owning adapter's image pricing for the route, when declared.
		*/
		imageRequestPricing(provider, model) {
			return this.adapters.get(provider)?.adapter.imageRequestPricing(provider, model);
		}
		/**
		* Resolve the exact text one durable file occurrence contributes to every
		* provider request in the current execution environment.
		* @param ref - durable verbatim file reference from model history.
		* @returns the same deterministic handle text used at adapter dispatch.
		*/
		fileRequestText(ref) {
			return fileHandleText(ref, this.fileReadPath(ref));
		}
		/** Detach typed adapter-owned modality metadata. */
		detachedModalities(modalities) {
			return modalities === void 0 ? void 0 : [...modalities];
		}
		/**
		* Discover models advertised by one registered provider. Catalog membership
		* does not constrain core routing. Catalog-driven entry points may restrict
		* selection and submission to the advertised models.
		* @param provider - registered provider route to inspect.
		* @returns detached model metadata in adapter-preferred order.
		*/
		async listModels(provider) {
			const models = await this.registration(provider).adapter.listModels(provider);
			const seen = /* @__PURE__ */ new Set();
			return models.map((model) => {
				if (typeof model.provider !== "string" || model.provider !== provider || typeof model.id !== "string" || model.id.length === 0 || typeof model.name !== "string" || model.name.length === 0 || model.description !== void 0 && typeof model.description !== "string" || seen.has(model.id)) throw new LlmError(`adapter returned invalid or duplicate model metadata for provider "${provider}"`, "INVALID_CATALOG");
				seen.add(model.id);
				const inputModalities = this.detachedModalities(model.inputModalities);
				return {
					provider: model.provider,
					id: model.id,
					name: model.name,
					...model.description === void 0 ? {} : { description: model.description },
					...inputModalities === void 0 ? {} : { inputModalities }
				};
			});
		}
		/**
		* Resolve and validate all metadata from the adapter that owns one exact
		* route. The result is detached from adapter-owned objects; catalog
		* membership remains advisory and does not control request routing.
		* @param provider - registered provider route to inspect.
		* @param model - exact model id passed to the adapter.
		* @param signal - optional cancellation for adapter-owned asynchronous lookup.
		* @returns exact model identity plus available context and reasoning metadata.
		*/
		async resolveModelInfo(provider, model, signal) {
			return this.resolveModelInfoFor(this.registration(provider), model, signal);
		}
		async resolveModelInfoFor(registration, model, signal) {
			const resolved = await registration.adapter.resolveModel(registration.provider.id, model, signal);
			return this.normalizeModelInfo(registration, model, resolved);
		}
		/** Validate and detach one adapter-returned exact model result. */
		normalizeModelInfo(registration, model, resolved) {
			const provider = registration.provider.id;
			if (typeof resolved.provider !== "string" || resolved.provider !== provider || typeof resolved.id !== "string" || resolved.id !== model || typeof resolved.name !== "string" || resolved.name.length === 0 || resolved.description !== void 0 && typeof resolved.description !== "string") throw new LlmError(`adapter returned invalid exact model metadata for provider "${provider}" model "${model}"`, "INVALID_MODEL_INFO");
			const context = resolved.context;
			if (context !== void 0 && (!Number.isInteger(context.contextWindow) || context.contextWindow <= 0)) throw new LlmError(`adapter returned invalid context metadata for provider "${provider}" model "${model}"`, "INVALID_MODEL_CONTEXT");
			const inputModalities = this.detachedModalities(resolved.inputModalities);
			const systemPromptUpdate = resolved.systemPromptUpdate;
			if (systemPromptUpdate !== void 0 && systemPromptUpdate !== "in-history") throw new LlmError(`adapter returned invalid system prompt update mode for provider "${provider}" model "${model}"`, "INVALID_MODEL_INFO");
			const toolUpdate = resolved.toolUpdate;
			if (toolUpdate !== void 0 && toolUpdate !== "in-history" && toolUpdate !== "addition-only") throw new LlmError(`adapter returned invalid tool update mode for provider "${provider}" model "${model}"`, "INVALID_MODEL_INFO");
			const defaultMaxTokens = resolved.defaultMaxTokens;
			if (defaultMaxTokens !== void 0 && (!Number.isSafeInteger(defaultMaxTokens) || defaultMaxTokens <= 0)) throw new LlmError(`adapter returned invalid default maxTokens for provider "${provider}" model "${model}"`, "INVALID_MODEL_MAX_TOKENS");
			const info = {
				provider,
				id: model,
				name: resolved.name,
				...resolved.description === void 0 ? {} : { description: resolved.description },
				...inputModalities === void 0 ? {} : { inputModalities },
				...context === void 0 ? {} : { context: { contextWindow: context.contextWindow } },
				...defaultMaxTokens === void 0 ? {} : { defaultMaxTokens },
				...resolved.systemPromptUpdate === void 0 ? {} : { systemPromptUpdate: resolved.systemPromptUpdate },
				...resolved.toolUpdate === void 0 ? {} : { toolUpdate: resolved.toolUpdate }
			};
			const reasoning = resolved.reasoning;
			if (reasoning === void 0) return info;
			if (reasoning.efforts.length === 0) throw new LlmError(`adapter returned invalid reasoning metadata for provider "${provider}" model "${model}"`, "INVALID_MODEL_REASONING");
			const seen = /* @__PURE__ */ new Set();
			const efforts = reasoning.efforts.map((effort) => {
				if (typeof effort.id !== "string" || effort.id.length === 0 || typeof effort.name !== "string" || effort.name.length === 0 || effort.description !== void 0 && typeof effort.description !== "string" || seen.has(effort.id)) throw new LlmError(`adapter returned invalid or duplicate reasoning effort metadata for provider "${provider}" model "${model}"`, "INVALID_MODEL_REASONING");
				seen.add(effort.id);
				return {
					id: effort.id,
					name: effort.name,
					...effort.description === void 0 ? {} : { description: effort.description }
				};
			});
			if (reasoning.defaultEffort !== void 0 && !seen.has(reasoning.defaultEffort)) throw new LlmError(`adapter returned an unknown default reasoning effort for provider "${provider}" model "${model}"`, "INVALID_MODEL_REASONING");
			return {
				...info,
				reasoning: {
					efforts,
					...reasoning.defaultEffort === void 0 ? {} : { defaultEffort: reasoning.defaultEffort }
				}
			};
		}
		/**
		* Validate a conversation call config against its exact model capability and
		* materialize adapter-configured defaults. Unsupported explicit efforts
		* reject before provider I/O; no clamping or aliasing is performed. This
		* standalone query does not bind a later dispatch; use {@link prepareCall}
		* when logging and streaming must share one adapter registration.
		* @param config - provider/model route and optional request controls.
		* @param signal - optional cancellation for adapter-owned capability lookup.
		* @returns a detached config only when a default must be materialized.
		*/
		async resolveCallConfig(config, signal) {
			return (await this.resolveCallFor(this.registration(config.provider), config, signal)).config;
		}
		async resolveCallFor(registration, config, signal) {
			const info = await this.resolveModelInfoFor(registration, config.model, signal);
			return this.resolveCallWithInfo(config, info);
		}
		/** Validate request controls against one already-bound exact model result. */
		resolveCallWithInfo(config, info) {
			const defaulted = config.maxTokens === void 0 && info.defaultMaxTokens !== void 0 ? {
				...config,
				maxTokens: info.defaultMaxTokens
			} : config;
			const reasoning = info.reasoning;
			const requested = defaulted.reasoningEffort;
			let resolvedConfig = defaulted;
			if (reasoning === void 0) {
				if (requested !== void 0) throw new LlmError(`provider "${config.provider}" model "${config.model}" does not support reasoning effort "${requested}"`, "UNSUPPORTED_REASONING_EFFORT");
			} else {
				const effective = requested ?? reasoning.defaultEffort;
				if (effective !== void 0) {
					if (!reasoning.efforts.some((effort) => effort.id === effective)) throw new LlmError(`provider "${config.provider}" model "${config.model}" does not support reasoning effort "${effective}"`, "UNSUPPORTED_REASONING_EFFORT");
					if (requested !== effective) resolvedConfig = {
						...defaulted,
						reasoningEffort: effective
					};
				}
			}
			return {
				config: resolvedConfig,
				...info.context === void 0 ? {} : { context: info.context },
				modelInfo: info
			};
		}
		/**
		* Resolve one call under its current adapter registration. The returned
		* one-shot handle keeps that registration across header logging and dispatch,
		* so HMR cannot combine one adapter's capability result with another adapter.
		* @param config - provider/model route and optional request controls.
		* @param signal - optional cancellation for adapter-owned capability lookup.
		* @returns a prepared config and its registration-bound stream entry point.
		*/
		async prepareCall(config, signal) {
			const registration = this.registration(config.provider);
			const adapterCall = await registration.adapter.prepareCall(config.provider, config.model, signal);
			const modelInfo = this.normalizeModelInfo(registration, config.model, adapterCall.model);
			const resolved = this.resolveCallWithInfo(config, modelInfo);
			const resolvedConfig = deepFreeze(structuredClone(resolved.config));
			const context = resolved.context === void 0 ? void 0 : deepFreeze(structuredClone(resolved.context));
			const adapterDefaults = deepFreeze({
				...config.reasoningEffort === void 0 && resolvedConfig.reasoningEffort !== void 0 ? { reasoningEffort: true } : {},
				...config.maxTokens === void 0 && resolvedConfig.maxTokens !== void 0 ? { maxTokens: true } : {}
			});
			let dispatched = false;
			return Object.freeze({
				config: resolvedConfig,
				retryPolicy: registration.retryPolicy,
				adapterDefaults,
				...context === void 0 ? {} : { context },
				...modelInfo.inputModalities === void 0 ? {} : { inputModalities: Object.freeze([...modelInfo.inputModalities]) },
				...modelInfo.systemPromptUpdate === void 0 ? {} : { systemPromptUpdate: modelInfo.systemPromptUpdate },
				...modelInfo.toolUpdate === void 0 ? {} : { toolUpdate: modelInfo.toolUpdate },
				stream: (options) => {
					if (dispatched) throw new LlmError("a prepared LLM call can only be dispatched once", "INVALID_PREPARED_CALL");
					if (!callConfigEquals(options, resolvedConfig)) throw new LlmError("prepared LLM call config changed before adapter dispatch", "INVALID_PREPARED_CALL");
					dispatched = true;
					return this.streamWithRegistration(options, {
						registration,
						config: resolvedConfig,
						modelInfo,
						dispatch: (options) => adapterCall.stream(options)
					});
				}
			});
		}
		registration(provider) {
			const registration = this.adapters.get(provider);
			if (!registration) throw new LlmError(`no adapter registered for provider "${provider}"`, "NO_ADAPTER");
			return registration;
		}
		/** Remove replay state whose historical route is owned by another adapter. */
		forAdapter(options, adapter) {
			const messages = options.messages.map((message) => {
				if (message.role !== "assistant") return message;
				const source = message.source;
				if (source.replayState === void 0) return message;
				if (this.adapters.get(source.provider)?.adapter === adapter) return message;
				return freezeMessage({
					...message,
					source: {
						kind: "model",
						provider: source.provider,
						model: source.model
					}
				});
			});
			if (messages.every((message, index) => message === options.messages[index])) return options;
			const filtered = {
				...options,
				messages
			};
			return Object.isFrozen(options) ? deepFreeze(filtered) : filtered;
		}
		/**
		* Resolve the current execution-world read path of one durable file
		* reference through the mounted attachment and filesystem providers.
		*/
		fileReadPath(ref) {
			let hostPath;
			try {
				hostPath = this.ctx.get("attachments")?.fileHostPath(ref);
			} catch {
				return;
			}
			if (hostPath === void 0) return void 0;
			return this.ctx.get("fs")?.processPathFromHostPath(hostPath);
		}
		/**
		* Final adapter boundary. Adapter selection, dispatch, iterator construction,
		* and iteration failures become one terminal failure chunk. Middleware and
		* downstream consumer failures remain thrown plugin or consumer errors.
		*/
		async *adapterStream(options, prepared) {
			let iterator;
			try {
				const registration = prepared?.registration ?? this.registration(options.provider);
				const adapter = registration.adapter;
				let modelInfo;
				let resolvedConfig;
				let dispatch;
				if (prepared === void 0) {
					const adapterCall = await adapter.prepareCall(options.provider, options.model, options.signal);
					modelInfo = this.normalizeModelInfo(registration, options.model, adapterCall.model);
					resolvedConfig = this.resolveCallWithInfo(options, modelInfo).config;
					dispatch = (options) => adapterCall.stream(options);
				} else {
					modelInfo = prepared.modelInfo;
					resolvedConfig = prepared.config;
					dispatch = prepared.dispatch;
				}
				if (prepared !== void 0 && !callConfigEquals(options, resolvedConfig)) throw new LlmError("prepared LLM call config changed before adapter dispatch", "INVALID_PREPARED_CALL");
				const resolvedOptions = callConfigEquals(options, resolvedConfig) ? options : Object.isFrozen(options) ? deepFreeze({
					...options,
					...resolvedConfig
				}) : {
					...options,
					...resolvedConfig
				};
				let projectedMessages = resolvedOptions.messages;
				if (projectedMessages.some((message) => contentHasFile(message.content))) projectedMessages = projectFilesToText(projectedMessages, (ref) => this.fileReadPath(ref));
				if (modelInfo.inputModalities !== void 0 && !modelInfo.inputModalities.includes("image") && projectedMessages.some((message) => contentHasImage(message.content))) projectedMessages = projectImagesForTextModel(projectedMessages);
				const projectedTools = projectToolUpdates(projectedMessages, resolvedOptions.tools, modelInfo.toolUpdate, resolvedOptions.toolHistory);
				projectedMessages = projectedTools.messages;
				let projectedOptions = resolvedOptions;
				if (projectedMessages !== resolvedOptions.messages || projectedTools.tools !== resolvedOptions.tools) {
					projectedOptions = {
						...resolvedOptions,
						messages: projectedMessages,
						...projectedTools.tools === void 0 ? {} : { tools: projectedTools.tools }
					};
					if (Object.isFrozen(resolvedOptions)) deepFreeze(projectedOptions);
				}
				iterator = dispatch(this.forAdapter(projectedOptions, adapter))[Symbol.asyncIterator]();
			} catch (error) {
				yield adapterFailureChunk(error, options.signal);
				return;
			}
			let completed = false;
			try {
				while (true) {
					let item;
					try {
						const next = await iterator.next();
						item = next.done ? { done: true } : {
							done: false,
							value: next.value
						};
					} catch (error) {
						completed = true;
						yield adapterFailureChunk(error, options.signal);
						return;
					}
					if (item.done) {
						completed = true;
						return;
					}
					yield item.value;
				}
			} finally {
				if (!completed) {
					const close = iterator.return?.bind(iterator);
					if (close) await close();
				}
			}
		}
		/**
		* Stream one model call as raw chunks (token-level deltas). Replay state is
		* retained only when the same adapter instance owns its historical provider
		* and the target provider. Final adapter selection remains fixed through
		* asynchronous exact-model resolution and dispatch. Adapter selection,
		* dispatch, and iteration failures become terminal `error` or `aborted`
		* finish chunks; middleware, nested-call, cleanup, and consumer failures
		* remain thrown.
		* @param options - the full request; `options.provider` selects the adapter.
		* @returns the chunk stream, possibly wrapped by `llm/stream` listeners.
		*/
		stream(options) {
			return this.streamWithRegistration(options);
		}
		streamWithRegistration(options, prepared) {
			return this.ctx.waterfall(this, "llm/stream", options, () => this.adapterStream(options, prepared));
		}
	};
})();
/** Convert one adapter throw into the stream protocol's terminal outcome. */
function adapterFailureChunk(error, signal) {
	const failure = normalizeLlmFailure(error);
	return {
		type: "finish",
		reason: signal?.aborted || failure.code === "ABORTED" ? {
			kind: "aborted",
			failure
		} : {
			kind: "error",
			failure
		}
	};
}
//#endregion
//#region node_modules/.pnpm/@deepseek-ai+dsh-sandbox@0._2cc6ce11d95db65b014013a78bf96eaa/node_modules/@deepseek-ai/dsh-sandbox/lib/index.js
/**
* The escalation vocabulary and choreography shared by every sandbox-enforcing
* tool family (`@deepseek-ai/dsh-tool-bash`, `@deepseek-ai/dsh-tool-fs`): the
* strictly-wider ladder, the argument-pairing validation, the model-facing
* denial/hint markers, and {@link approveEscalation} — the ordered fail-closed
* sequence that resolves a `sandbox_permissions` request through a
* user-approval channel BEFORE anything executes. One home keeps the two
* families' approval ordering and verbatim error texts from drifting apart.
*
* The channel is a minimal STRUCTURAL function shape ({@link EscalationAsk}),
* not the approval service type: the tool layer — which owns the agent, the
* call id, and the tool name — closes over `ctx.approval.request(...)` and
* hands the closure down, so this package never depends on the approval or
* agent packages.
*
* @module dsh-sandbox/escalation
*/
/**
* The strictly-wider table: what a call whose effective mode is the key may
* escalate TO. Checked at EXECUTION, never baked into a tool schema — the
* schema's enum is {@link ESCALATION_TARGETS}, because schemas are
* registry-global while the effective mode is per-call truth.
*/
const WIDER_MODES = {
	"read-only": ["workspace-write", "danger-full-access"],
	"workspace-write": ["danger-full-access"]
};
/**
* The closed escalation-target vocabulary — every mode a call could ever
* escalate TO (`read-only` is the floor; nothing escalates to it). Advertised
* whenever the mounted capability confines: cutting the enum down to the modes
* wider than the composition's DEFAULT would strand a session whose effective
* mode sits below it (a `danger-full-access` default would advertise nothing
* while a narrower-switched session stays confined with no lever).
*/
const ESCALATION_TARGETS = ["workspace-write", "danger-full-access"];
/**
* Validate the escalation argument pairing a tool schema cannot express:
* `sandbox_permissions` and `justification` travel together — an approval
* prompt without a reason, or a reason driving nothing, is a malformed ask —
* and the justification must be a non-empty sentence.
* @param sandboxPermissions - the raw `sandbox_permissions` argument, if given.
* @param justification - the raw `justification` argument, if given.
*/
function validateEscalationArgs(sandboxPermissions, justification) {
	if (sandboxPermissions !== void 0 && justification === void 0) throw new Error("invalid escalation: sandbox_permissions requires a justification");
	if (justification !== void 0 && sandboxPermissions === void 0) throw new Error("invalid escalation: justification is only valid together with sandbox_permissions");
	if (justification !== void 0 && justification.trim().length === 0) throw new Error("invalid justification: expected a non-empty sentence");
}
/**
* Resolve a sandbox permission request before execution. Repeating the call's
* effective mode returns it without approval. A strictly wider mode requires
* approval and applies only to this call. Narrower or unsupported targets,
* missing approval services or agents for widening, and non-grant outcomes
* throw before execution.
* @param request - the escalation to judge (see {@link EscalationRequest}).
* @param approval - the approval ingredients the tool holds (see {@link EscalationApproval}).
* @returns the granted mode, consumed by the one call that asked.
*/
async function approveEscalation(request, approval) {
	const { requestedMode: mode, effectiveMode, justification, subject } = request;
	if (mode === effectiveMode) return effectiveMode;
	if (!(WIDER_MODES[effectiveMode] ?? []).includes(mode)) throw new Error(`sandbox escalation to "${mode}" is not strictly wider than this call's current "${effectiveMode}" mode`);
	if (approval.approver === void 0) throw new Error(`sandbox escalation to "${mode}" requires approval, but no approval service is composed`);
	if (approval.agent === void 0) throw new Error(`sandbox escalation to "${mode}" requires approval, but the call has no agent to route it through`);
	const outcome = await approval.approver.request({
		agent: approval.agent,
		toolName: approval.toolName,
		callId: approval.callId,
		reason: `escalate sandbox to ${mode}: ${justification}`,
		displayReason: {
			en: `Allow this operation with ${mode} permissions: ${justification}`,
			zh: `允许本次操作使用 ${mode} 权限：${justification}`
		},
		...approval.signal ? { signal: approval.signal } : {}
	});
	switch (outcome) {
		case "allowed-once": return mode;
		case "rejected": throw new Error(`the user rejected escalating this ${subject} to "${mode}"; it stays denied, so stop and explain instead of working around it`);
		case "cancelled": throw new Error(`approval for escalating to "${mode}" was cancelled`);
		case "unavailable": throw new Error(`sandbox escalation to "${mode}" requires approval, but no approval channel is available`);
		default: return assertNever(outcome, "EscalationOutcome");
	}
}
//#endregion
//#region node_modules/.pnpm/@deepseek-ai+dsh-tools@0.2._0055658947bc774f21f98df07f5a8468/node_modules/@deepseek-ai/dsh-tools/lib/index.js
/**
* Enforced JSON Schema subset shared by tool outputs, generated PTC mode
* types, subagents, and workflows. The subset accepts any JSON root, an
* annotation-only schema for unconstrained JSON, one scalar `type`, object
* `properties`/`required`/boolean `additionalProperties`, array `items`,
* type-correct scalar `enum`/`const`, and exact-one `oneOf`.
*
* Unsupported or misplaced keywords reject rather than being accepted without
* enforcement. Consumers that require an object root apply
* {@link assertObjectJsonSchema} before accepting input.
* @module dsh-tools/json-schema
*/
/**
* Thrown when a raw schema falls outside the enforced subset. `violations`
* lists every offending path instead of stopping at the first author error.
*/
var JsonSchemaError = class extends HarnessError {
	/** Individual schema violations in walk order. */
	violations;
	constructor(violations) {
		super(`unsupported JSON schema: ${violations.join("; ")}`, "UNSUPPORTED_SCHEMA");
		this.name = "JsonSchemaError";
		this.violations = violations;
	}
};
const CONSTRAINT_KEYWORDS = /* @__PURE__ */ new Set([
	"type",
	"oneOf",
	"properties",
	"required",
	"additionalProperties",
	"items",
	"enum",
	"const"
]);
const ANNOTATION_KEYWORDS = /* @__PURE__ */ new Set([
	"description",
	"title",
	"default",
	"examples"
]);
const SCHEMA_TYPES = [
	"object",
	"array",
	"string",
	"number",
	"integer",
	"boolean",
	"null"
];
/** Whether a realm-owned intrinsic prototype is backed by its native constructor. */
function hasIntrinsicConstructor(prototype, name) {
	const constructor = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
	if (typeof constructor !== "function") return false;
	try {
		return constructor.name === name && constructor.prototype === prototype && Function.prototype.toString.call(constructor) === `function ${name}() { [native code] }`;
	} catch {
		return false;
	}
}
/** Whether a candidate is one realm's intrinsic `Object.prototype`. */
function isIntrinsicObjectPrototype(value) {
	return Object.getPrototypeOf(value) === null && hasIntrinsicConstructor(value, "Object");
}
/**
* Test for a realm-agnostic plain JSON record without accepting arrays or
* exotic objects.
* @param value - candidate record from any JavaScript realm.
* @returns Whether the value has a plain-object prototype chain.
*/
function isPlainJsonRecord(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	try {
		const prototype = Object.getPrototypeOf(value);
		return prototype === null || typeof prototype === "object" && isIntrinsicObjectPrototype(prototype);
	} catch {
		return false;
	}
}
/** Whether an array uses one realm's intrinsic `Array.prototype`. */
function hasPlainArrayPrototype(value) {
	const prototype = Object.getPrototypeOf(value);
	if (!Array.isArray(prototype) || !hasIntrinsicConstructor(prototype, "Array")) return false;
	const objectPrototype = Object.getPrototypeOf(prototype);
	return typeof objectPrototype === "object" && objectPrototype !== null && isIntrinsicObjectPrototype(objectPrototype);
}
/** Return whether a record contains only own enumerable string keys. */
function hasOnlyEnumerableStringKeys(value) {
	try {
		return Reflect.ownKeys(value).every((key) => typeof key === "string" && Object.prototype.propertyIsEnumerable.call(value, key));
	} catch {
		return false;
	}
}
/**
* Test for an ordinary schema record whose keys survive JSON projection.
* @param value - candidate record from any JavaScript realm.
* @returns Whether the record has an intrinsic prototype and only own enumerable string keys.
*/
function isJsonSchemaRecord(value) {
	return isPlainJsonRecord(value) && hasOnlyEnumerableStringKeys(value);
}
/**
* Test for a dense ordinary array with no JSON-invisible decorations.
* @param value - candidate array from any JavaScript realm.
* @returns Whether the array is intrinsic, dense, and undecorated.
*/
function isPlainJsonArray(value) {
	if (!Array.isArray(value)) return false;
	try {
		if (!hasPlainArrayPrototype(value) || Reflect.ownKeys(value).length !== value.length + 1) return false;
		for (let index = 0; index < value.length; index++) if (!Object.hasOwn(value, index)) return false;
		return true;
	} catch {
		return false;
	}
}
/** Lossless finite JSON number, excluding negative zero. */
function isJsonNumber(value) {
	return typeof value === "number" && Number.isFinite(value) && !Object.is(value, -0);
}
/** Whether a scalar is valid for one declared schema type. */
function scalarMatches(type, value) {
	switch (type) {
		case "string": return typeof value === "string";
		case "number": return isJsonNumber(value);
		case "integer": return isJsonNumber(value) && Number.isInteger(value);
		case "boolean": return typeof value === "boolean";
		case "null": return value === null;
		/* v8 ignore next -- JsonSchemaScalarType is closed; this retains compile-time exhaustiveness. */
		default: return assertNever(type, "JsonSchemaType");
	}
}
/** Keywords that are invalid beside `oneOf`. */
const ONE_OF_SIBLING_KEYWORDS = [
	"properties",
	"required",
	"additionalProperties",
	"items",
	"enum",
	"const"
];
/** Validate object-only fields after its property schemas have been visited. */
function checkObjectSchemaTail(node, path, properties, violations) {
	const hasRequired = Object.hasOwn(node, "required");
	const required = hasRequired ? node.required : void 0;
	if (hasRequired) if (!isPlainJsonArray(required) || required.some((entry) => typeof entry !== "string")) violations.push(`${path}.required must be an array of strings`);
	else {
		const declared = isJsonSchemaRecord(properties) ? properties : {};
		for (const key of required) if (!Object.hasOwn(declared, key)) violations.push(`${path}.required names "${key}" which is not in properties`);
	}
	if (Object.hasOwn(node, "additionalProperties") && typeof node.additionalProperties !== "boolean") violations.push(`${path}.additionalProperties must be a boolean`);
}
/** Collect every violation for one raw schema tree without using the JavaScript call stack. */
function checkSchemaNode(root, rootPath, violations, seen) {
	const tasks = [{
		kind: "enter",
		node: root,
		path: rootPath
	}];
	for (let task = tasks.pop(); task !== void 0; task = tasks.pop()) {
		if (task.kind === "leave") {
			seen.delete(task.node);
			continue;
		}
		if (task.kind === "one-of-tail") {
			for (const key of ONE_OF_SIBLING_KEYWORDS) if (Object.hasOwn(task.node, key)) violations.push(`${task.path}.${key} is not supported beside oneOf`);
			continue;
		}
		if (task.kind === "object-tail") {
			checkObjectSchemaTail(task.node, task.path, task.properties, violations);
			continue;
		}
		const { node, path } = task;
		if (!isJsonSchemaRecord(node)) {
			violations.push(`${path} must be a schema object`);
			continue;
		}
		if (seen.has(node)) {
			violations.push(`${path} is circular`);
			continue;
		}
		seen.add(node);
		tasks.push({
			kind: "leave",
			node
		});
		for (const key of Object.keys(node)) {
			if (CONSTRAINT_KEYWORDS.has(key)) continue;
			if (ANNOTATION_KEYWORDS.has(key)) {
				try {
					if (!isJsonValue(node[key])) violations.push(`${path}.${key} annotation must be lossless JSON data`);
				} catch {
					violations.push(`${path}.${key} annotation must be lossless JSON data`);
				}
				continue;
			}
			violations.push(`${path}.${key} is not a supported keyword (subset: type/oneOf/properties/required/additionalProperties/items/enum/const + annotations)`);
		}
		if (Object.hasOwn(node, "description") && typeof node.description !== "string") violations.push(`${path}.description must be a string`);
		if (Object.hasOwn(node, "title") && typeof node.title !== "string") violations.push(`${path}.title must be a string`);
		const hasType = Object.hasOwn(node, "type");
		const hasOneOf = Object.hasOwn(node, "oneOf");
		if (hasType && hasOneOf) {
			violations.push(`${path} cannot declare both type and oneOf`);
			continue;
		}
		if (!hasType && !hasOneOf) {
			for (const key of ONE_OF_SIBLING_KEYWORDS) if (Object.hasOwn(node, key)) violations.push(`${path}.${key} requires type or oneOf`);
			continue;
		}
		if (hasOneOf) {
			const oneOf = node.oneOf;
			tasks.push({
				kind: "one-of-tail",
				node,
				path
			});
			if (!isPlainJsonArray(oneOf) || oneOf.length < 2) violations.push(`${path}.oneOf must be an array of at least two schemas`);
			else for (let index = oneOf.length - 1; index >= 0; index--) tasks.push({
				kind: "enter",
				node: oneOf[index],
				path: `${path}.oneOf[${index}]`
			});
			continue;
		}
		const type = node.type;
		if (typeof type !== "string" || !SCHEMA_TYPES.includes(type)) {
			violations.push(Array.isArray(type) ? `${path}.type must be a single type string (type arrays are not supported)` : `${path}.type must be one of ${SCHEMA_TYPES.join("/")}`);
			continue;
		}
		const schemaType = type;
		for (const [key, types] of Object.entries({
			properties: ["object"],
			required: ["object"],
			additionalProperties: ["object"],
			items: ["array"],
			enum: [
				"string",
				"number",
				"integer",
				"boolean",
				"null"
			],
			const: [
				"string",
				"number",
				"integer",
				"boolean",
				"null"
			]
		})) if (Object.hasOwn(node, key) && !types.includes(schemaType)) violations.push(`${path}.${key} is not supported on type "${schemaType}"`);
		switch (schemaType) {
			case "object": {
				const properties = Object.hasOwn(node, "properties") ? node.properties : void 0;
				tasks.push({
					kind: "object-tail",
					node,
					path,
					properties
				});
				if (Object.hasOwn(node, "properties")) if (!isJsonSchemaRecord(properties)) violations.push(`${path}.properties must be an object of schemas`);
				else {
					const entries = Object.entries(properties);
					for (let index = entries.length - 1; index >= 0; index--) {
						const entry = entries[index];
						/* v8 ignore next -- the loop is bounded by the captured entry count. */
						if (entry === void 0) continue;
						tasks.push({
							kind: "enter",
							node: entry[1],
							path: `${path}.properties.${entry[0]}`
						});
					}
				}
				break;
			}
			case "array":
				if (Object.hasOwn(node, "items")) tasks.push({
					kind: "enter",
					node: node.items,
					path: `${path}.items`
				});
				break;
			case "string":
			case "number":
			case "integer":
			case "boolean":
			case "null": {
				const hasEnum = Object.hasOwn(node, "enum");
				const allowed = hasEnum ? node.enum : void 0;
				const enumValid = isPlainJsonArray(allowed) && allowed.length > 0 && allowed.every((entry) => scalarMatches(schemaType, entry));
				if (hasEnum && !enumValid) violations.push(`${path}.enum must be a non-empty array of ${schemaType} values`);
				const hasConst = Object.hasOwn(node, "const");
				const declaredConst = hasConst ? node.const : void 0;
				const constValid = scalarMatches(schemaType, declaredConst);
				if (hasConst) {
					if (!constValid) violations.push(`${path}.const must be a ${schemaType} value`);
					else if (enumValid && !allowed.includes(declaredConst)) violations.push(`${path}.const must be one of ${path}.enum when both are declared`);
				}
				break;
			}
			/* v8 ignore next -- schemaType was narrowed from the closed SCHEMA_TYPES table above. */
			default: assertNever(schemaType, "JsonSchemaType");
		}
	}
}
/**
* Assert that an arbitrary raw schema uses only the enforced subset.
* Annotation-only schemas are accepted as the standard unconstrained-JSON
* form; callers that require an object root use {@link assertObjectJsonSchema}.
* @param schema - untrusted raw JSON Schema.
* @returns Assertion that the schema belongs to the supported subset.
*/
function assertSupportedJsonSchema(schema) {
	const violations = [];
	checkSchemaNode(schema, "schema", violations, /* @__PURE__ */ new Set());
	if (violations.length > 0) throw new JsonSchemaError(violations);
}
/** Safely test the lossless JSON boundary when a getter may throw. */
function safelyIsJsonValue(value) {
	try {
		return isJsonValue(value);
	} catch {
		return false;
	}
}
/** Root-aware diagnostic path for the parameter validator's empty sentinel. */
function diagnosticPath(path) {
	return path === "" ? "arguments" : path;
}
/** Append one object property without a leading dot at an implicit root. */
function propertyPath(path, key) {
	return path === "" ? key : `${path}.${key}`;
}
/** The generic exception-containment diagnostic owned by one valid schema node. */
function losslessValueViolation(path) {
	return [`"${diagnosticPath(path)}" must be a lossless JSON value`];
}
/** Append diagnostics without spreading a potentially wide child result as call arguments. */
function appendViolations(target, source) {
	for (const violation of source) target.push(violation);
}
/** Initialize one validation frame with empty aggregation state. */
function valueFrame(node, value, path) {
	return {
		node,
		value,
		path,
		catches: false,
		phase: "start",
		children: [],
		childIndex: 0,
		violations: [],
		tailViolations: [],
		matches: 0
	};
}
/** Validate one scalar node after its primitive type check. */
function checkScalarValue(node, value, path) {
	const allowed = Object.hasOwn(node, "enum") ? node.enum : void 0;
	if (allowed !== void 0 && !allowed.includes(value)) return [`"${diagnosticPath(path)}" must be one of ${JSON.stringify(allowed)}`];
	if (Object.hasOwn(node, "const") && value !== node.const) return [`"${diagnosticPath(path)}" must be ${JSON.stringify(node.const)}`];
	return [];
}
/** Validate one trusted schema/value pair with explicit frames rather than recursive calls. */
function checkValue(schema, value, path) {
	const frames = [valueFrame(schema, value, path)];
	let rootResult;
	const receive = (result) => {
		const parent = frames.at(-1);
		if (parent === void 0) {
			rootResult = result;
			return;
		}
		if (parent.kind === "oneOf") {
			if (result.length === 0) parent.matches++;
		} else appendViolations(parent.violations, result);
	};
	const finish = (result) => {
		frames.pop();
		receive(result);
	};
	while (frames.length > 0) {
		const frame = frames.at(-1);
		/* v8 ignore next -- the loop condition guarantees a current frame. */
		if (frame === void 0) break;
		try {
			if (frame.phase === "children") {
				if (frame.childIndex < frame.children.length) {
					const child = frame.children[frame.childIndex];
					/* v8 ignore next -- childIndex is bounded by children.length. */
					if (child === void 0) throw new Error("missing schema-value child frame");
					frame.childIndex++;
					frames.push(valueFrame(child.node, child.value, child.path));
					continue;
				}
				if (frame.kind === "oneOf") {
					finish(frame.matches === 1 ? [] : [`"${diagnosticPath(frame.path)}" must match exactly one oneOf branch (matched ${frame.matches})`]);
					continue;
				}
				appendViolations(frame.violations, frame.tailViolations);
				if (frame.violations.length > 0) finish(frame.violations);
				else if (frame.kind === "object") finish(safelyIsJsonValue(frame.value) ? [] : [`"${diagnosticPath(frame.path)}" must be a lossless JSON object`]);
				else finish(safelyIsJsonValue(frame.value) ? [] : [`"${diagnosticPath(frame.path)}" must be a dense lossless JSON array`]);
				continue;
			}
			const nodeType = Object.hasOwn(frame.node, "type") ? frame.node.type : void 0;
			frame.catches = !(nodeType !== void 0 && !SCHEMA_TYPES.includes(nodeType));
			const oneOf = Object.hasOwn(frame.node, "oneOf") ? frame.node.oneOf : void 0;
			if (oneOf !== void 0) {
				frame.kind = "oneOf";
				frame.children = Array.from(oneOf, (branch) => ({
					node: branch,
					value: frame.value,
					path: frame.path
				}));
				frame.childIndex = 0;
				frame.matches = 0;
				frame.phase = "children";
				continue;
			}
			if (nodeType === void 0) {
				finish(safelyIsJsonValue(frame.value) ? [] : losslessValueViolation(frame.path));
				continue;
			}
			switch (nodeType) {
				case "object": {
					if (!isPlainJsonRecord(frame.value)) {
						finish([`"${diagnosticPath(frame.path)}" must be an object`]);
						break;
					}
					const properties = Object.hasOwn(frame.node, "properties") ? frame.node.properties ?? {} : {};
					const violations = [];
					const required = Object.hasOwn(frame.node, "required") ? frame.node.required ?? [] : [];
					for (const key of required) if (!Object.hasOwn(frame.value, key) || frame.value[key] === void 0) violations.push(`missing required property "${propertyPath(frame.path, key)}"`);
					const children = [];
					for (const [key, child] of Object.entries(properties)) {
						if (!Object.hasOwn(frame.value, key) || frame.value[key] === void 0) continue;
						children.push({
							node: child,
							value: frame.value[key],
							path: propertyPath(frame.path, key)
						});
					}
					const tailViolations = [];
					if (Object.hasOwn(frame.node, "additionalProperties") && frame.node.additionalProperties === false) {
						for (const key of Object.keys(frame.value)) if (!Object.hasOwn(properties, key)) tailViolations.push(`"${propertyPath(frame.path, key)}" is not a declared property (additionalProperties: false)`);
					}
					frame.kind = "object";
					frame.children = children;
					frame.childIndex = 0;
					frame.violations = violations;
					frame.tailViolations = tailViolations;
					frame.phase = "children";
					break;
				}
				case "array": {
					if (!Array.isArray(frame.value)) {
						finish([`"${diagnosticPath(frame.path)}" must be an array`]);
						break;
					}
					const items = Object.hasOwn(frame.node, "items") ? frame.node.items : void 0;
					const children = items === void 0 ? [] : frame.value.flatMap((entry, index) => [{
						node: items,
						value: entry,
						path: `${frame.path}[${index}]`
					}]);
					frame.kind = "array";
					frame.children = children;
					frame.childIndex = 0;
					frame.violations = [];
					frame.phase = "children";
					break;
				}
				case "string":
					finish(typeof frame.value === "string" ? checkScalarValue(frame.node, frame.value, frame.path) : [`"${diagnosticPath(frame.path)}" must be a string`]);
					break;
				case "number":
					finish(typeof frame.value !== "number" ? [`"${diagnosticPath(frame.path)}" must be a number`] : !isJsonNumber(frame.value) ? [`"${diagnosticPath(frame.path)}" must be a finite JSON number`] : checkScalarValue(frame.node, frame.value, frame.path));
					break;
				case "integer":
					finish(!isJsonNumber(frame.value) || !Number.isInteger(frame.value) ? [`"${diagnosticPath(frame.path)}" must be an integer`] : checkScalarValue(frame.node, frame.value, frame.path));
					break;
				case "boolean":
					finish(typeof frame.value === "boolean" ? checkScalarValue(frame.node, frame.value, frame.path) : [`"${diagnosticPath(frame.path)}" must be a boolean`]);
					break;
				case "null":
					finish(frame.value === null ? checkScalarValue(frame.node, frame.value, frame.path) : [`"${diagnosticPath(frame.path)}" must be null`]);
					break;
				default: finish(assertNever(nodeType, "JsonSchemaType"));
			}
		} catch (error) {
			let failed = frames.pop();
			while (failed !== void 0 && !failed.catches) failed = frames.pop();
			if (failed === void 0) throw error;
			receive(losslessValueViolation(failed.path));
		}
	}
	/* v8 ignore next -- every root frame finishes or throws. */
	return rootResult ?? losslessValueViolation(path);
}
/**
* Validate a candidate value against an asserted raw schema. The function is
* total for arbitrary values and returns path-qualified violations.
* @param schema - a schema accepted by {@link assertSupportedJsonSchema}.
* @param value - the candidate JSON value.
* @param path - root label used in diagnostics.
* @returns All violations in walk order; empty means valid.
*/
function validateJsonSchemaValue(schema, value, path = "value") {
	return checkValue(schema, value, path);
}
/** Unified JSON-value schema DSL, inference, compilation, and typed tool helper. @module dsh-tools/schema */
const ANNOTATION_KEYS = [
	"description",
	"title",
	"default",
	"examples"
];
/** Throw one author-schema violation through the shared schema error type. */
function authorError(message) {
	throw new JsonSchemaError([message]);
}
/** Copy own annotation fields for validation by the raw-schema boundary. */
function copyAnnotations(source, target) {
	if (Object.hasOwn(source, "description")) target.description = source.description;
	if (Object.hasOwn(source, "title")) target.title = source.title;
	if (Object.hasOwn(source, "default")) target.default = source.default;
	if (Object.hasOwn(source, "examples")) target.examples = source.examples;
}
/** Reject author-only keys outside one node's declared vocabulary. */
function assertAuthorKeys(source, path, allowed) {
	for (const key of Object.keys(source)) if (!allowed.includes(key)) authorError(`${path}.${key} is not supported by the value schema DSL`);
}
/** Install a compiled node without giving `__proto__` assignment semantics. */
function assignCompiledNode(destination, node) {
	switch (destination.kind) {
		case "root":
			destination.holder.value = node;
			break;
		case "property":
			Object.defineProperty(destination.target, destination.key, {
				value: node,
				enumerable: true,
				configurable: true,
				writable: true
			});
			break;
		case "item":
			destination.target.items = node;
			break;
		case "one-of": destination.target[destination.index] = node;
	}
}
/** Install a compiled property map at its root or containing object node. */
function assignCompiledPropertyMap(destination, compiled) {
	if (destination.kind === "root") destination.holder.value = compiled;
	else destination.target.properties = compiled.properties;
}
/** Execute an author-schema compilation task graph without recursive descent. */
function runSchemaCompiler(initial) {
	const seen = /* @__PURE__ */ new Set();
	const tasks = [initial];
	for (let task = tasks.pop(); task !== void 0; task = tasks.pop()) {
		if (task.kind === "leave") {
			seen.delete(task.input);
			continue;
		}
		if (task.kind === "property-map-tail") {
			if (task.required.length > 0) {
				task.compiled.required = task.required;
				if (task.destination.kind === "object") task.destination.target.required = task.required;
			}
			continue;
		}
		if (task.kind === "property") {
			if (!isJsonSchemaRecord(task.property)) authorError(`${task.path} must be a value schema object`);
			if (Object.hasOwn(task.property, "required") && task.property.required !== true) authorError(`${task.path}.required must be true when present`);
			if (Object.hasOwn(task.property, "required") && task.property.required === true) task.required.push(task.key);
			tasks.push({
				kind: "value",
				input: task.property,
				path: task.path,
				allowRequired: true,
				destination: {
					kind: "property",
					target: task.properties,
					key: task.key
				}
			});
			continue;
		}
		if (task.kind === "property-map") {
			if (!isJsonSchemaRecord(task.input)) authorError(`${task.path} must be an object of value schemas`);
			if (seen.has(task.input)) authorError(`${task.path} is circular`);
			seen.add(task.input);
			const compiled = { properties: {} };
			const required = [];
			assignCompiledPropertyMap(task.destination, compiled);
			tasks.push({
				kind: "leave",
				input: task.input
			});
			tasks.push({
				kind: "property-map-tail",
				compiled,
				required,
				destination: task.destination
			});
			const entries = Object.entries(task.input);
			for (let index = entries.length - 1; index >= 0; index--) {
				const entry = entries[index];
				/* v8 ignore next -- the loop is bounded by the captured entry count. */
				if (entry === void 0) continue;
				tasks.push({
					kind: "property",
					property: entry[1],
					path: `${task.path}.${entry[0]}`,
					key: entry[0],
					properties: compiled.properties,
					required
				});
			}
			continue;
		}
		const { input, path } = task;
		if (!isJsonSchemaRecord(input)) authorError(`${path} must be a value schema object`);
		if (seen.has(input)) authorError(`${path} is circular`);
		seen.add(input);
		const authorKeys = [...ANNOTATION_KEYS, ...task.allowRequired ? ["required"] : []];
		const node = {};
		assignCompiledNode(task.destination, node);
		tasks.push({
			kind: "leave",
			input
		});
		if (Object.hasOwn(input, "oneOf")) {
			assertAuthorKeys(input, path, [
				...authorKeys,
				"oneOf",
				"type"
			]);
			if (Object.hasOwn(input, "type")) authorError(`${path} cannot declare both type and oneOf`);
			if (!isPlainJsonArray(input.oneOf)) authorError(`${path}.oneOf must be an array of at least two value schemas`);
			const branches = [];
			node.oneOf = branches;
			copyAnnotations(input, node);
			for (let index = input.oneOf.length - 1; index >= 0; index--) tasks.push({
				kind: "value",
				input: input.oneOf[index],
				path: `${path}.oneOf[${index}]`,
				allowRequired: false,
				destination: {
					kind: "one-of",
					target: branches,
					index
				}
			});
			continue;
		}
		const inputType = Object.hasOwn(input, "type") ? input.type : void 0;
		switch (inputType) {
			case "json":
				assertAuthorKeys(input, path, [...authorKeys, "type"]);
				copyAnnotations(input, node);
				break;
			case "object":
				assertAuthorKeys(input, path, [
					...authorKeys,
					"type",
					"properties",
					"additionalProperties"
				]);
				if (!Object.hasOwn(input, "additionalProperties") || typeof input.additionalProperties !== "boolean") authorError(`${path}.additionalProperties must be explicitly true or false`);
				node.type = "object";
				copyAnnotations(input, node);
				node.additionalProperties = input.additionalProperties;
				if (Object.hasOwn(input, "properties")) tasks.push({
					kind: "property-map",
					input: input.properties,
					path: `${path}.properties`,
					destination: {
						kind: "object",
						target: node
					}
				});
				break;
			case "array":
				assertAuthorKeys(input, path, [
					...authorKeys,
					"type",
					"items"
				]);
				node.type = "array";
				copyAnnotations(input, node);
				if (Object.hasOwn(input, "items")) tasks.push({
					kind: "value",
					input: input.items,
					path: `${path}.items`,
					allowRequired: false,
					destination: {
						kind: "item",
						target: node
					}
				});
				break;
			case "string":
			case "number":
			case "integer":
			case "boolean":
			case "null":
				assertAuthorKeys(input, path, [
					...authorKeys,
					"type",
					"enum",
					"const"
				]);
				node.type = inputType;
				copyAnnotations(input, node);
				if (Object.hasOwn(input, "enum")) {
					if (!isPlainJsonArray(input.enum)) authorError(`${path}.enum must be a non-empty array of scalar values`);
					node.enum = Array.from(input.enum, (entry) => entry);
				}
				if (Object.hasOwn(input, "const")) node.const = input.const;
				break;
			default: authorError(`${path}.type must be string/number/integer/boolean/null/array/object/json, or use oneOf`);
		}
	}
}
/** Compile one implicit property map, collecting per-property requiredness. */
function compilePropertyMap(input, path) {
	const holder = {};
	runSchemaCompiler({
		kind: "property-map",
		input,
		path,
		destination: {
			kind: "root",
			holder
		}
	});
	/* v8 ignore next -- the root task assigns before scheduling any descendants. */
	return holder.value ?? authorError(`${path} did not compile`);
}
/** Compile one author node without applying any consumer root restriction. */
function compileValueSchema(input, path) {
	const holder = {};
	runSchemaCompiler({
		kind: "value",
		input,
		path,
		allowRequired: false,
		destination: {
			kind: "root",
			holder
		}
	});
	/* v8 ignore next -- the root task assigns before scheduling any descendants. */
	return holder.value ?? authorError(`${path} did not compile`);
}
/**
* Compile one author-facing value schema to the enforced raw JSON Schema
* subset. The author-only `json` node becomes an annotation-only schema.
* @param spec - schema for any JSON-value root.
* @returns The asserted raw schema projection.
*/
function valueSchemaSpecToJsonSchema(spec) {
	const schema = compileValueSchema(spec, "schema");
	assertSupportedJsonSchema(schema);
	return schema;
}
/**
* Compile the implicit open parameter object into raw JSON Schema.
* @param spec - per-property parameter definitions.
* @returns An object-rooted raw schema with no implicit-root openness override.
*/
function parameterSchemaSpecToJsonSchema(spec) {
	const compiled = compilePropertyMap(spec, "parameters");
	const schema = {
		type: "object",
		properties: compiled.properties,
		...compiled.required === void 0 ? {} : { required: compiled.required }
	};
	assertSupportedJsonSchema(schema);
	return schema;
}
/** Invalid model-generated arguments for a typed tool. */
var ToolArgsError = class extends HarnessError {
	/** Individual violations in schema-walk order. */
	violations;
	constructor(violations) {
		super(`invalid arguments: ${violations.join("; ")}`, "INVALID_ARGS");
		this.name = "ToolArgsError";
		this.violations = violations;
	}
};
/**
* Define a first-party tool with inferred arguments and strict execution
* validation. Replay-only presenters validate softly and fall back to generic
* rendering for obsolete logged arguments.
* @param options - typed definition and optional finalizer and presenters.
* @returns A registry-ready definition.
*/
function defineTool(options) {
	const userExecute = options.execute;
	const userFinalizeContent = options.finalizeContent;
	const userProjectContent = options.projectContent;
	const userRender = options.output.render;
	const userPresentationMeta = options.output.presentationMeta;
	const userPresentCall = options.presentCall;
	const userPresentResult = options.presentResult;
	const userIsConcurrencySafe = options.isConcurrencySafe;
	if (options.timeoutMs !== void 0 && (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0)) throw new Error(`defineTool(${options.name}): timeoutMs must be a positive finite number`);
	const parameters = parameterSchemaSpecToJsonSchema(options.parameters);
	const outputSchema = valueSchemaSpecToJsonSchema(options.output.schema);
	const validate = (args) => validateJsonSchemaValue(parameters, args, "");
	const tool = {
		name: options.name,
		description: options.description,
		parameters,
		output: {
			schema: outputSchema,
			render(args, value) {
				return userRender(args, value);
			},
			...userPresentationMeta !== void 0 ? { presentationMeta(args, value) {
				return userPresentationMeta(args, value);
			} } : {}
		},
		...options.deferLoading === true ? { deferLoading: options.deferLoading } : {},
		...options.timeoutMs !== void 0 ? { timeoutMs: options.timeoutMs } : {},
		async execute(args, exec) {
			const violations = validate(args);
			if (violations.length > 0) throw new ToolArgsError(violations);
			return userExecute(args, exec);
		}
	};
	if (userProjectContent) tool.projectContent = (exec, result) => userProjectContent(exec, result);
	if (userFinalizeContent) tool.finalizeContent = (exec, result) => userFinalizeContent(exec, result);
	if (userPresentCall) tool.presentCall = (args) => {
		if (validate(args).length > 0) return void 0;
		return userPresentCall(args);
	};
	if (userPresentResult) tool.presentResult = (args, result) => {
		if (validate(args).length > 0) return void 0;
		return userPresentResult(args, result);
	};
	if (userIsConcurrencySafe) tool.isConcurrencySafe = (args) => {
		if (validate(args).length > 0) return false;
		return userIsConcurrencySafe(args);
	};
	return tool;
}
/**
* PTC mode `run_code` transport. Programs call the registry's agent-visible
* tools through nested executions scheduled under the native concurrency
* contract; each sub-dispatch is logged for reconstruction, while only the
* outer curated result enters model history.
* @module @deepseek-ai/dsh-tools/src/ptc
*/
/** The model-facing name of the PTC mode tool. */
const RUN_CODE_NAME = "run_code";
/**
* The TypeScript flavor: the fallback for a schema read with no runtime
* mounted ({@link resolveFlavor} owns which readers reach that). A real
* assembly always resolves a runtime first, so the model never sees this
* fallback outside its own language.
*/
const TYPESCRIPT_FLAVOR = {
	description: "Execute a TypeScript program against the available tools. Takes two required arguments: `code`, the BODY of an async function (erasable syntax only; top-level `await` and `return` work), and `description`, a short summary of what the program does. Call tools as `await tools.name(args)` per the declarations in the system prompt. Only what you print or return is program output — curate it. Image-bearing subtool results are attached after the run.",
	codeDescription: "The program: the body of an async TypeScript function."
};
/** Per-language `run_code` schema flavors (see {@link RunCodeFlavor}); one entry per {@link PtcSdkLanguage}. */
const RUN_CODE_FLAVORS = {
	typescript: TYPESCRIPT_FLAVOR,
	python: {
		description: "Execute a Python program against the available tools. Takes two required arguments: `code`, the BODY of an async function (top-level `await` and `return` work), and `description`, a short summary of what the program does. Call tools as `await tools.name(args)` per the declarations in the system prompt. Use `print(...)` and/or `return <value>` for program output — curate it. Image-bearing subtool results are attached after the run.",
		codeDescription: "The program: the body of an async Python function."
	}
};
/**
* The `description` parameter's model-facing description: language-independent
* (the UI label contract is the same for every runtime), shared between the
* static spec and the language-aware `parameters` getter so the two emissions
* can never drift.
*/
const RUN_CODE_DESCRIPTION_PARAM_DESCRIPTION = "Clear, concise description of what this program does in active voice, 5-10 words (shown in the UI). Examples: \"Count TODO markers across packages\"; \"Read failing test and its fixture\"; \"Rename config key in every cordis.yml\".";
const RUN_CODE_CONTROLS = {
	timeoutMs: {
		type: "number",
		description: "Positive elapsed-time budget in milliseconds, capped by the deployment maximum."
	},
	sandbox_permissions: {
		type: "string",
		enum: [...ESCALATION_TARGETS],
		description: "Wider sandbox mode for this complete program execution; requires justification and approval."
	},
	justification: {
		type: "string",
		description: "Reason this complete program needs wider access, shown to the user for approval. Use the language of the user’s current request."
	}
};
function controlParameters(runtime) {
	if (runtime === void 0) return RUN_CODE_CONTROLS;
	return {
		...runtime.timeout === void 0 ? {} : { timeoutMs: {
			...RUN_CODE_CONTROLS.timeoutMs,
			description: `Positive elapsed-time budget in milliseconds, including nested tool and approval waits. Default ${runtime.timeout.defaultMs}; capped at ${runtime.timeout.maxMs}. Zero does not disable the deadline.`
		} },
		...runtime.sandboxMode === void 0 ? {} : {
			sandbox_permissions: RUN_CODE_CONTROLS.sandbox_permissions,
			justification: RUN_CODE_CONTROLS.justification
		}
	};
}
function escalationGuidance(runtime) {
	return runtime?.sandboxMode === void 0 ? "" : " A sandbox escalation approves this complete program for one execution only. Nested tools retain their own policies and approvals. Request wider access only after evidence of a denial. Earlier effects may already have completed: inspect them before explicitly retrying. Programs are never replayed automatically.";
}
/**
* Resolve the {@link RunCodeFlavor} for the loaded runtime's language, read at
* schema-emission time so the model-visible `run_code` schema always matches
* the SDK section's language. `peekRuntime` returns `undefined` only when no
* runtime is mounted, which reaches this function through definition readers
* and `schemas()` — the doc-catalog harvest is the only shipped one, and none
* of them feeds a model, because `wireSchemas` calls `requirePtcRuntime`
* before projecting — so that path degrades to {@link TYPESCRIPT_FLAVOR}. A
* mounted runtime whose language has no flavor entry fails loud, exactly as
* `requirePtcRuntime` rejects it at assembly. Keeping this table in step with
* `SDK_RENDERERS` is the compiler's job ({@link PtcSdkLanguage}); what this
* guard owns is the runtime-supplied language neither table knows, which never
* yields a wrong-language schema for a real runtime.
*/
function resolveFlavor(peekRuntime) {
	const runtime = peekRuntime();
	if (runtime === void 0) return TYPESCRIPT_FLAVOR;
	const flavor = RUN_CODE_FLAVORS[runtime.language];
	if (!Object.hasOwn(RUN_CODE_FLAVORS, runtime.language) || flavor === void 0) {
		const known = Object.keys(RUN_CODE_FLAVORS).map((name) => JSON.stringify(name)).join(", ");
		throw new Error(`dsh-tools: no run_code schema flavor registered for runtime language ${JSON.stringify(runtime.language)} (known: ${known})`);
	}
	return flavor;
}
/**
* Thrown by `run_code` when the program run itself failed — a program
* exception, a budget expiry, an abort, or substrate death. Extends
* {@link HarnessError} (`code: 'CODE_RUN_FAILED'`); the registry's execution
* pipeline converts it into a structured `isError` result whose text carries
* the failure kind plus the captured logs, so the model can self-correct.
*/
var CodeRunFailedError = class extends HarnessError {
	constructor(message) {
		super(message, "CODE_RUN_FAILED");
		this.name = "CodeRunFailedError";
	}
};
/**
* Snapshot one binding call's argument as lossless JSON, then snapshot that
* detached value again so dispatch and logging stay independent without
* reintroducing structured-clone's platform-specific nesting limit.
*/
function jsonNormalizeArgs(value) {
	let snapshot;
	try {
		snapshot = snapshotJsonValue(value);
	} catch (error) {
		throw new Error(`tool arguments must be lossless JSON: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (snapshot === void 0) throw new Error("tool arguments must be lossless JSON (call the tool with an arguments object, e.g. `{}`)");
	const logged = snapshotJsonValue(snapshot);
	/* v8 ignore next -- snapshot is already a detached lossless JSON value. */
	if (logged === void 0) throw new Error("tool arguments could not be detached for durable logging");
	return {
		dispatched: snapshot,
		logged
	};
}
/** Two-space JSON presentation, matching the existing shallow `run_code` text contract. */
const JSON_INDENT = "  ";
/**
* ECMAScript caps `JSON.stringify`'s `space` string at ten characters. The
* renderer also caps TOTAL indentation there, compacting deeper subtrees, so
* formatted output remains linear in the canonical JSON size.
*/
const MAX_JSON_INDENT_CHARS = 10;
/** Render one non-string JSON root without recursive traversal or unbounded indentation growth. */
function renderJsonValue(value) {
	const chunks = [];
	const tasks = [{
		kind: "value",
		value,
		depth: 0,
		compact: false
	}];
	for (let task = tasks.pop(); task !== void 0; task = tasks.pop()) {
		if (task.kind === "text") {
			chunks.push(task.text);
			continue;
		}
		const current = task.value;
		if (current === null || typeof current === "boolean" || typeof current === "number") {
			chunks.push(String(current));
			continue;
		}
		if (typeof current === "string") {
			chunks.push(JSON.stringify(current));
			continue;
		}
		const compact = task.compact || (task.depth + 1) * 2 > MAX_JSON_INDENT_CHARS;
		const childDepth = task.depth + 1;
		if (Array.isArray(current)) {
			chunks.push("[");
			if (current.length === 0) {
				chunks.push("]");
				continue;
			}
			tasks.push({
				kind: "text",
				text: compact ? "]" : `\n${JSON_INDENT.repeat(task.depth)}]`
			});
			for (let index = current.length - 1; index >= 0; index--) {
				const item = current[index];
				/* v8 ignore next -- canonical JsonValue arrays are dense. */
				if (item === void 0) throw new Error("cannot render a sparse JSON array");
				tasks.push({
					kind: "value",
					value: item,
					depth: childDepth,
					compact
				});
				tasks.push({
					kind: "text",
					text: compact ? index === 0 ? "" : "," : `${index === 0 ? "\n" : ",\n"}${JSON_INDENT.repeat(childDepth)}`
				});
			}
			continue;
		}
		const keys = Object.keys(current);
		chunks.push("{");
		if (keys.length === 0) {
			chunks.push("}");
			continue;
		}
		tasks.push({
			kind: "text",
			text: compact ? "}" : `\n${JSON_INDENT.repeat(task.depth)}}`
		});
		for (let index = keys.length - 1; index >= 0; index--) {
			const key = keys[index];
			/* v8 ignore next -- the loop is bounded by the captured key count. */
			if (key === void 0) throw new Error("cannot render a missing JSON object key");
			const item = current[key];
			/* v8 ignore next -- canonical JsonValue records contain no undefined properties. */
			if (item === void 0) throw new Error("cannot render an undefined JSON object property");
			tasks.push({
				kind: "value",
				value: item,
				depth: childDepth,
				compact
			});
			tasks.push({
				kind: "text",
				text: compact ? `${index === 0 ? "" : ","}${JSON.stringify(key)}:` : `${index === 0 ? "\n" : ",\n"}${JSON_INDENT.repeat(childDepth)}${JSON.stringify(key)}: `
			});
		}
	}
	return chunks.join("");
}
/** Render one present program completion value for the model-facing result text. */
function renderValue(value) {
	return typeof value === "string" ? value : renderJsonValue(value);
}
/**
* Build the `run_code` {@link ToolDefinition}: required `code` and
* `description` parameters, executed through the dispatch bridge described
* above. The
* registry reserves it as presentation infrastructure under non-native modes,
* outside the filterable global/scoped capability layers.
* @param registry - the owning registry (sub-calls go through its `execute`,
*   bindings cover its registered tools).
* @param options - the registry-private capabilities described above.
* @returns the registry-ready definition.
*/
function createRunCodeTool(registry, options) {
	const { requireRuntime, peekRuntime, maxParallel, shapeDispatchLog } = options;
	const definition = defineTool({
		name: RUN_CODE_NAME,
		description: TYPESCRIPT_FLAVOR.description,
		parameters: {
			code: {
				type: "string",
				required: true,
				description: TYPESCRIPT_FLAVOR.codeDescription
			},
			description: {
				type: "string",
				required: true,
				description: RUN_CODE_DESCRIPTION_PARAM_DESCRIPTION
			},
			...RUN_CODE_CONTROLS
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					logs: {
						type: "array",
						required: true,
						items: { type: "string" }
					},
					result: { type: "json" },
					sandbox: {
						type: "object",
						additionalProperties: false,
						properties: {
							mode: {
								type: "string",
								required: true,
								enum: [
									"read-only",
									"workspace-write",
									"danger-full-access"
								]
							},
							denied: {
								type: "boolean",
								required: true
							},
							enforcement: {
								type: "string",
								enum: ["full", "partial"]
							}
						}
					}
				}
			},
			render: (_args, value) => {
				const rendered = value.result === void 0 ? "" : renderValue(value.result);
				const parts = [value.logs.join("\n"), rendered].filter((part) => part.length > 0);
				if (value.sandbox?.enforcement === "partial") parts.push("File sandbox enforcement is partial on this host.");
				if (value.sandbox?.denied) parts.push(`The ${value.sandbox.mode} file sandbox denied an operation.${escalationGuidance(peekRuntime())}`);
				return [{
					type: "text",
					text: parts.length > 0 ? parts.join("\n") : "(run_code completed with no output)"
				}];
			}
		},
		async execute(args, exec) {
			if (args.description.trim().length === 0) throw new Error("invalid description: expected a non-empty string");
			const runtime = requireRuntime();
			validateEscalationArgs(args.sandbox_permissions, args.justification);
			if (args.timeoutMs !== void 0 && runtime.timeout === void 0) throw new Error("timeoutMs is not available for this PTC runtime");
			if (args.timeoutMs !== void 0 && (!Number.isFinite(args.timeoutMs) || args.timeoutMs <= 0)) throw new Error("invalid timeoutMs: expected a positive finite number");
			const standingPolicy = runtime.sandboxMode === void 0 ? void 0 : options.resolveSandboxPolicy(exec);
			let policy = standingPolicy;
			if (args.sandbox_permissions !== void 0 && args.justification !== void 0) {
				if (standingPolicy === void 0) throw new Error("sandbox_permissions is not available for this PTC runtime");
				const approvedMode = await approveEscalation({
					requestedMode: args.sandbox_permissions,
					justification: args.justification,
					effectiveMode: standingPolicy.mode,
					subject: "program"
				}, {
					approver: options.peekApprover(),
					agent: exec.agent,
					callId: exec.callId,
					toolName: RUN_CODE_NAME,
					signal: exec.signal
				});
				policy = {
					...standingPolicy,
					mode: approvedMode
				};
			}
			exec.signal.throwIfAborted();
			const runController = new AbortController();
			const onOuterAbort = () => {
				runController.abort(exec.signal.reason);
			};
			exec.signal.addEventListener("abort", onOuterAbort, { once: true });
			let dispatches = 0;
			const pendingQueue = [];
			const inFlight = /* @__PURE__ */ new Set();
			/** Tracked settle-event side work (log-content listener + append), drained at run settlement. */
			const logWork = /* @__PURE__ */ new Set();
			const commitQueue = [];
			let exclusiveActive = false;
			let driving = false;
			let driverRun = Promise.resolve();
			let wake;
			const wakeup = () => {
				const release = wake;
				wake = void 0;
				release?.();
			};
			/**
			* The single ordered lane. Each pass commits the head-of-line settled
			* dispatch (ordered post-execute), then starts the next queued entry if
			* its slot is free (ordered pre-execute), and otherwise sleeps until a
			* body settles or a new submission arrives. One run reaching the
			* empty-queues/empty-pool state is quiescence.
			*/
			const drive = () => {
				if (driving) return driverRun;
				driving = true;
				driverRun = (async () => {
					try {
						for (;;) {
							const signal = new Promise((resolve) => {
								wake = resolve;
							});
							const commitHead = commitQueue[0];
							if (commitHead !== void 0 && commitHead.settled) {
								commitQueue.shift();
								await commitHead.commit();
								if (commitHead.mode === "exclusive") exclusiveActive = false;
								continue;
							}
							const head = pendingQueue[0];
							if (head !== void 0) {
								if (runController.signal.aborted) {
									pendingQueue.shift();
									head.abandon();
									continue;
								}
								const mode = head.classify();
								if (!exclusiveActive && (mode === "exclusive" ? inFlight.size === 0 : inFlight.size < maxParallel)) {
									if (mode === "exclusive") exclusiveActive = true;
									head.mode = mode;
									pendingQueue.shift();
									commitQueue.push(head);
									await head.start();
									const flight = head.flight.finally(() => {
										inFlight.delete(flight);
										wakeup();
									});
									inFlight.add(flight);
									continue;
								}
							}
							if (pendingQueue.length === 0 && commitQueue.length === 0 && inFlight.size === 0) return;
							await signal;
						}
					} finally {
						driving = false;
						wake = void 0;
					}
				})();
				return driverRun;
			};
			/** Every dispatch settled AND committed; nothing can start (the run is aborted at call time). */
			const drainDispatches = async () => {
				await drive();
				while (logWork.size > 0) await Promise.allSettled([...logWork]);
			};
			const runOver = () => runController.signal.aborted;
			const binding = (schema) => async (rawArgs) => {
				const { name } = schema;
				if (runOver()) throw new Error(`run_code run is over (${String(runController.signal.reason)}); ${name} not dispatched`);
				const normalized = jsonNormalizeArgs(rawArgs);
				const n = ++dispatches;
				const subCallId = brandString(`${String(exec.callId)}:ptc:${n}`);
				const input = {
					callId: subCallId,
					rootCallId: exec.rootCallId,
					name,
					schema,
					arguments: normalized.dispatched,
					...exec.agent ? { agent: exec.agent } : {},
					parent: exec.token,
					signal: runController.signal
				};
				const scheduler = registry[TOOL_RUNTIME_SCHEDULER];
				const outcome = await new Promise((resolve, reject) => {
					let parked;
					const settle = (result) => {
						resolve(result.isError ? {
							isError: true,
							message: result.error.message
						} : {
							isError: false,
							value: result.value
						});
						const agent = exec.agent;
						if (agent === void 0) return;
						const task = (async () => {
							const logged = await shapeDispatchLog({
								exec,
								agent,
								subCallId,
								name,
								isError: result.isError,
								content: result.content
							});
							agent.session.append("tool/ptc-dispatch", {
								rootCallId: exec.rootCallId,
								parentCallId: exec.callId,
								subCallId,
								name,
								arguments: normalized.logged,
								isError: result.isError,
								...result.error?.info === void 0 ? {} : { error: result.error.info },
								content: logged
							});
						})().finally(() => {
							logWork.delete(task);
						});
						logWork.add(task);
					};
					pendingQueue.push({
						flight: Promise.resolve(),
						settled: false,
						classify: () => registry.executionMode(input).kind,
						abandon: () => {
							reject(/* @__PURE__ */ new Error(`run_code run is over (${String(runController.signal.reason)}); ${name} tool call abandoned`));
						},
						async start() {
							exec.agent?.session.append("tool/ptc-dispatch-start", {
								rootCallId: exec.rootCallId,
								parentCallId: exec.callId,
								subCallId,
								name,
								arguments: normalized.logged
							});
							const prepared = await scheduler.prepare(input);
							if (prepared.kind === "dispatch") {
								this.flight = scheduler.dispatch(prepared.exec).then((dispatchOutcome) => {
									parked = {
										kind: dispatchOutcome.kind,
										exec: prepared.exec,
										result: dispatchOutcome.result
									};
									this.settled = true;
								});
								return;
							}
							parked = {
								kind: prepared.kind,
								exec: prepared.exec,
								result: prepared.result
							};
							this.settled = true;
						},
						async commit() {
							/* v8 ignore next -- commit() runs only after `settled` flipped, which set parked. */
							if (parked === void 0) return;
							const result = parked.kind === "post-result" ? await scheduler.finalize(parked.exec, parked.result) : scheduler.finish(parked.exec, parked.result);
							if (!result.isError && result.content.some((block) => block.type === "image")) exec.deferContext(createUserMessage({
								content: result.content,
								source: { kind: "ptc-mode" }
							}));
							for (const context of result.additionalContexts ?? []) exec.deferContext(context);
							if (result.concludesTurn) exec.concludeTurn();
							settle(result);
							while (logWork.size > maxParallel) await Promise.race(logWork);
						}
					});
					wakeup();
					drive();
				});
				if (runOver()) throw new Error(`run_code run is over (${String(runController.signal.reason)}); ${name} result discarded`);
				if (outcome.isError) throw new Error(outcome.message);
				return outcome.value;
			};
			const functions = Object.create(null);
			for (const schema of registry.schemas(exec.agent)) {
				if (schema.name === "run_code") continue;
				Object.defineProperty(functions, schema.name, {
					enumerable: true,
					value: binding(deepFreeze(schema))
				});
			}
			try {
				let result;
				try {
					result = await runtime.run(runtime.resolve({
						program: args.code,
						bindings: [{
							global: "tools",
							functions,
							errorClass: {
								name: "ToolCallError",
								memberNameProperty: "toolName"
							}
						}],
						signal: runController.signal,
						...exec.agent?.session.header.cwd !== void 0 ? { cwd: exec.agent.session.header.cwd } : {},
						...policy !== void 0 ? { sandboxPolicy: policy } : {},
						...args.timeoutMs !== void 0 ? { timeoutMs: args.timeoutMs } : {}
					}));
				} finally {
					runController.abort("run_code settled");
					await drainDispatches();
				}
				if (result.error) {
					const logsText = result.logs.length > 0 ? `\nCaptured output:\n${result.logs.join("\n")}` : "";
					const sandboxText = result.sandbox === void 0 ? "" : `\nFile sandbox: ${result.sandbox.mode}${result.sandbox.enforcement === void 0 ? "" : `; enforcement: ${result.sandbox.enforcement}`}${result.sandbox.denied ? "; operation denied" : ""}.`;
					throw new CodeRunFailedError(`code run failed (${result.error.kind}): ${result.error.message}${logsText}${sandboxText}${result.sandbox?.denied ? escalationGuidance(runtime) : ""}`);
				}
				return {
					logs: result.logs,
					...result.sandbox === void 0 ? {} : { sandbox: result.sandbox },
					...result.value !== void 0 ? { result: result.value } : {}
				};
			} finally {
				exec.signal.removeEventListener("abort", onOuterAbort);
			}
		},
		presentCall: (args) => ({
			card: "generic",
			title: args.description,
			kind: "execute",
			rawInput: args.code
		})
	});
	Object.defineProperty(definition, "description", {
		enumerable: true,
		get: () => {
			const runtime = peekRuntime();
			const instructions = runtime?.executionInstructions;
			return resolveFlavor(peekRuntime).description + (instructions ? ` ${instructions}` : "") + (runtime === void 0 ? "" : " The working directory is the Session's current directory.") + escalationGuidance(runtime);
		}
	});
	Object.defineProperty(definition, "parameters", {
		enumerable: true,
		get: () => parameterSchemaSpecToJsonSchema({
			code: {
				type: "string",
				required: true,
				description: resolveFlavor(peekRuntime).codeDescription
			},
			description: {
				type: "string",
				required: true,
				description: RUN_CODE_DESCRIPTION_PARAM_DESCRIPTION
			},
			...controlParameters(peekRuntime())
		})
	});
	return definition;
}
/**
* PTC mode codegen: the pure projection from registered tool schemas to the TypeScript SDK
* text the model programs against (the `tools:sdk` prompt section). Sibling of
* `json-schema.ts` — `schemas()` (native function calling) and this module (the generated
* `declare const tools` API) are two projections of the same store.
* @module @deepseek-ai/dsh-tools/src/ts-types
*/
/** Property names that are valid bare TS identifiers; anything else is quoted. */
const IDENTIFIER$1 = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
/** Render an object key: bare when it is a valid identifier, quoted otherwise (every name stays reachable, no aliasing). */
function renderKey(name) {
	return IDENTIFIER$1.test(name) ? name : JSON.stringify(name);
}
/** One `indent`-deep line prefix (two spaces per level). */
function pad$1(indent) {
	return "  ".repeat(indent);
}
/** A one-line JSDoc block for a schema `description`, or no lines when there is none. */
function docLines$1(description, indent) {
	if (typeof description !== "string" || description.length === 0) return [];
	const collapsed = description.replace(/\s+/g, " ").trim();
	return [`${pad$1(indent)}/** ${collapsed.replaceAll("*/", String.raw`*\/`)} */`];
}
/** Render one scalar already validated by the unified schema boundary. */
function renderScalar(value) {
	return JSON.stringify(value);
}
/** Render a validated scalar `const`/`enum`, falling back to the broad type. */
function renderConstrainedScalar$1(node, type) {
	const broad = type === "integer" ? "number" : type;
	if (Object.hasOwn(node, "const")) return renderScalar(node.const);
	if (Object.hasOwn(node, "enum")) return node.enum.map(renderScalar).join(" | ");
	return broad;
}
/** Build one document from captured parts while retaining the legacy array-parenthesization test. */
function typeDocumentFrom(parts) {
	return {
		parts,
		containsUnionOrIntersection: parts.some((part) => typeof part === "string" ? part.includes("|") || part.includes("&") : part.containsUnionOrIntersection)
	};
}
/** Build a small document without an intermediate array at each call site. */
function typeDocument(...parts) {
	return typeDocumentFrom(parts);
}
/** Flatten a nested document with an explicit work stack. */
function flattenTypeDocument(document) {
	const chunks = [];
	const tasks = [document];
	for (let task = tasks.pop(); task !== void 0; task = tasks.pop()) {
		if (typeof task === "string") {
			chunks.push(task);
			continue;
		}
		for (let index = task.parts.length - 1; index >= 0; index--) {
			const part = task.parts[index];
			/* v8 ignore next -- the loop is bounded by the captured part count. */
			if (part !== void 0) tasks.push(part);
		}
	}
	return chunks.join("");
}
/** Initialize one schema-render frame with empty aggregation state. */
function schemaRenderFrame(node, indent) {
	return {
		node,
		indent,
		phase: "start",
		children: [],
		childIndex: 0,
		childDocuments: [],
		entries: []
	};
}
/** Render an already asserted schema to a composable document. */
function renderSupportedSchema(schema, indent) {
	const frames = [schemaRenderFrame(schema, indent)];
	let rootDocument;
	const finish = (document) => {
		frames.pop();
		const parent = frames.at(-1);
		if (parent === void 0) rootDocument = document;
		else parent.childDocuments.push(document);
	};
	while (frames.length > 0) {
		const frame = frames.at(-1);
		/* v8 ignore next -- the loop condition guarantees a current frame. */
		if (frame === void 0) break;
		if (frame.phase === "children") {
			if (frame.childIndex < frame.children.length) {
				const child = frame.children[frame.childIndex];
				/* v8 ignore next -- childIndex is bounded by children.length. */
				if (child === void 0) throw new Error("missing schema render child");
				frame.childIndex++;
				frames.push(schemaRenderFrame(child.node, child.indent));
				continue;
			}
			if (frame.kind === "oneOf") {
				const parts = [];
				for (let index = 0; index < frame.childDocuments.length; index++) {
					if (index > 0) parts.push(" | ");
					const child = frame.childDocuments[index];
					/* v8 ignore next -- child documents correspond one-to-one with children. */
					if (child !== void 0) parts.push(child);
				}
				finish(typeDocumentFrom(parts));
				continue;
			}
			if (frame.kind === "array") {
				const child = frame.childDocuments[0];
				/* v8 ignore next -- array frames always schedule exactly one child. */
				if (child === void 0) throw new Error("missing array item type");
				finish(child.containsUnionOrIntersection ? typeDocument("(", child, ")[]") : typeDocument(child, "[]"));
				continue;
			}
			const required = new Set(frame.node.required);
			const parts = ["{"];
			for (let index = 0; index < frame.entries.length; index++) {
				const entry = frame.entries[index];
				const child = frame.childDocuments[index];
				/* v8 ignore next -- object entries and child documents have the same length. */
				if (entry === void 0 || child === void 0) throw new Error("missing object property type");
				const [name, prop] = entry;
				for (const line of docLines$1(prop.description, frame.indent + 1)) parts.push("\n", line);
				parts.push("\n", `${pad$1(frame.indent + 1)}${renderKey(name)}${required.has(name) ? "" : "?"}: `, child, ";");
			}
			parts.push("\n", `${pad$1(frame.indent)}}`);
			const declared = typeDocumentFrom(parts);
			finish(frame.node.additionalProperties === false ? declared : typeDocument(declared, " & Record<string, JsonValue>"));
			continue;
		}
		const node = frame.node;
		if (node.oneOf !== void 0) {
			frame.kind = "oneOf";
			frame.children = Array.from(node.oneOf, (child) => ({
				node: child,
				indent: frame.indent
			}));
			frame.childIndex = 0;
			frame.childDocuments = [];
			frame.phase = "children";
			continue;
		}
		if (node.type === void 0) {
			finish(typeDocument("JsonValue"));
			continue;
		}
		switch (node.type) {
			case "string":
			case "number":
			case "integer":
			case "boolean":
			case "null":
				finish(typeDocument(renderConstrainedScalar$1(node, node.type)));
				break;
			case "array":
				if (node.items === void 0) finish(typeDocument("JsonValue[]"));
				else {
					frame.kind = "array";
					frame.children = [{
						node: node.items,
						indent: frame.indent
					}];
					frame.childIndex = 0;
					frame.childDocuments = [];
					frame.phase = "children";
				}
				break;
			case "object": {
				const open = node.additionalProperties !== false;
				const entries = Object.entries(node.properties ?? {});
				if (entries.length === 0) finish(typeDocument(open ? "Record<string, JsonValue>" : "Record<string, never>"));
				else {
					frame.kind = "object";
					frame.entries = entries;
					frame.children = entries.map(([, child]) => ({
						node: child,
						indent: frame.indent + 1
					}));
					frame.childIndex = 0;
					frame.childDocuments = [];
					frame.phase = "children";
				}
				break;
			}
			/* v8 ignore next -- assertSupportedJsonSchema narrowed this closed type union. */
			default: finish(typeDocument("unknown"));
		}
	}
	/* v8 ignore next -- every root frame produces one document. */
	return rootDocument ?? typeDocument("unknown");
}
/**
* Map one enforced JSON-Schema node to a TypeScript type literal. Supports
* every unified schema construct and returns `unknown` for malformed or
* unsupported inputs without throwing.
* @param schema - the JSON-Schema node (any shape; hostile inputs degrade).
* @param indent - the indentation level for nested object members.
* @returns the TS type text (multi-line for objects with properties).
*/
function jsonSchemaToTs(schema, indent = 0) {
	try {
		assertSupportedJsonSchema(schema);
		return flattenTypeDocument(renderSupportedSchema(schema, indent));
	} catch {
		return "unknown";
	}
}
/** The fixed model-facing usage contract rendered above the declarations (see the PTC mode Agent Note's "What the model sees"). */
const SDK_INSTRUCTIONS$1 = `## Writing code for run_code

\`run_code\` takes two required arguments: \`code\` — the body of an async TypeScript function (erasable syntax only — no \`enum\` or namespaces; type annotations are advisory, the code runs type-stripped) — and \`description\`, a short summary of what the program does. The declarations below are SDK bindings for this program. A declaration does not make its name a directly callable tool; only names supplied as separate tool schemas may be called directly.`;
const SDK_PROGRAM_INSTRUCTIONS = `Inside the program:

- Call tools as \`await tools.name(args)\` — quoted access for exotic names: \`tools["my-tool"](args)\`. Every call resolves to the tool's typed canonical JSON value. Tool arguments must be lossless JSON.
- A FAILED tool call rejects with \`ToolCallError\`, whose \`toolName\` identifies the failed tool and whose \`message\` is human-readable — \`try/catch\` it to handle and continue.
- Independent read-only calls MAY overlap under \`Promise.all\` (safe calls run concurrently; mutating calls run alone, in submission order). Sequence dependent work with \`await\`.
- Emit results with \`return\` and/or \`console.log(...)\`. Only what you print or return is program output. A successful tool result containing an image is attached after the run so you can inspect it on the next step; every other intermediate result stays out of the conversation, so extract just what you need.

Program-only SDK bindings:`;
/** Whether one string schema accepts the literal used by the bash example. */
function acceptsExampleString(schema, value) {
	return schema?.type === "string" && (schema.const === void 0 || schema.const === value) && (schema.enum === void 0 || schema.enum.includes(value));
}
/** Render the bash example only when its literal arguments satisfy the current parameter schema. */
function renderBashExample(schemas) {
	const bash = schemas.find((schema) => schema.name === "bash");
	if (bash === void 0) return "";
	const parameters = bash.parameters;
	if (parameters.type !== "object") return "";
	const required = parameters.required ?? [];
	if (required.some((name) => name !== "command" && name !== "description")) return "";
	if (!acceptsExampleString(parameters.properties?.command, "pwd")) return "";
	const needsDescription = required.includes("description");
	if (needsDescription && !acceptsExampleString(parameters.properties?.description, "Show current directory")) return "";
	return ` When no separate \`bash\` schema is supplied, invoke a declared \`bash\` binding inside \`run_code\`:\n\n\`run_code({ code: "return await tools.bash({ command: 'pwd'${needsDescription ? ", description: 'Show current directory'" : ""} })", description: "Show current directory" })\``;
}
/**
* Render the full `tools:sdk` prompt section: the fixed usage instructions
* plus one `declare const tools` interface covering every given tool.
* Deterministic — tools are emitted in lexicographic name order, so an
* unchanged tool set produces byte-identical text across assemblies. The sort
* is not a total order on byte-equal names, so two schemas sharing a name
* would render in argument order; the caller's visible-capability map is keyed
* by name, so the input never carries a duplicate.
* @param schemas - the tool schemas to declare (the caller excludes
*   `run_code` itself).
* @returns the complete section text.
*/
function renderToolsSdk(schemas) {
	const sorted = [...schemas].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
	const argsMembers = [];
	const outputMembers = [];
	for (const schema of sorted) {
		argsMembers.push(...docLines$1(schema.description, 1));
		argsMembers.push(`${pad$1(1)}${renderKey(schema.name)}: ${jsonSchemaToTs(schema.parameters, 1)};`);
		outputMembers.push(`${pad$1(1)}${renderKey(schema.name)}: ${jsonSchemaToTs(schema.output, 1)};`);
	}
	const declaration = [
		`interface ToolArgsMap {${argsMembers.length > 0 ? `\n${argsMembers.join("\n")}\n` : ""}}`,
		`interface ToolOutputMap {${outputMembers.length > 0 ? `\n${outputMembers.join("\n")}\n` : ""}}`,
		"type ToolName = keyof ToolOutputMap",
		[
			"declare class ToolCallError extends Error {",
			"  readonly name: \"ToolCallError\";",
			"  readonly toolName: ToolName;",
			"}"
		].join("\n"),
		[
			"declare const tools: {",
			"  [K in ToolName]: (args: ToolArgsMap[K]) => Promise<ToolOutputMap[K]>;",
			"}"
		].join("\n")
	].join("\n\n");
	return `${SDK_INSTRUCTIONS$1}${renderBashExample(sorted)}\n\n${SDK_PROGRAM_INSTRUCTIONS}\n\n\`\`\`ts\ntype JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }\n\n${declaration}\n\`\`\``;
}
/**
* PTC mode codegen — Python flavor. The pure projection from registered tool schemas to the
* Python SDK text the model programs against under `runtime.language === 'python'`. Sibling of
* {@link ./ts-types.ts | ts-types.ts}; the two files are two projections of the same registry
* store, keyed by the loaded {@link @deepseek-ai/dsh-ptc-runtime#PtcRuntime.language | PTC
* runtime's language}.
*
* Under `mode: 'ptc'` the native tool schemas are omitted from the request, so this generated
* SDK is the model's ONLY source for each tool's argument names, required fields, types,
* descriptions, and canonical output shapes; under `mode: 'both'` the native schemas ship
* alongside it and it is one of two. Object-shaped arguments and outputs therefore render as one
* named `TypedDict` per tool (and per nested object), not an opaque `dict[str, Any]`, so the
* shape survives into the program under the mode that has nothing else to carry it.
* @module @deepseek-ai/dsh-tools/src/py-types
*/
/**
* The reference grammar's `xid_start xid_continue*` — the set
* `str.isidentifier()` accepts on a CPython whose Unicode tables match the
* engine's. See {@link isBareIdentifier} for what a version skew does.
*/
const IDENTIFIER = /^[\p{XID_Start}_]\p{XID_Continue}*$/u;
/**
* Whether a name can be emitted as a bare Python identifier rather than
* routed to the subscript/`dict[str, Any]` path.
*
* Python identifiers are not ASCII: `路径` is as legal a field name as `path`,
* and rejecting it would degrade the whole enclosing object, dropping every
* field's name, requiredness, and type — information whose only source under
* `mode: 'ptc'` is this generated text.
*
* NFKC stability is a second and separate condition, because CPython
* normalizes identifiers at compile time while JSON keys are compared as
* written: `ﬁeld` would be declared and reachable as `field`, so the SDK would
* advertise a key under a spelling the harness never accepts, and two keys
* that normalize together would collapse into one declaration. Those names
* take the subscript path, which carries their exact bytes.
*
* `IDENTIFIER` matches `str.isidentifier()` (measured on Node 22.23.1 vs
* CPython 3.9.6 tables): the equivalence holds inside the two versions' shared
* tables, and the skew characters below are exactly where that pair diverges.
* The predicate as a whole is deliberately stricter than `isidentifier()`,
* which does not test NFKC stability: `'ﬁeld'.isidentifier()` is True and
* this returns false.
*
* Both conditions are evaluated against the ENGINE's Unicode tables, and the
* two sides are versioned independently — `\p{XID_Start}`/`\p{XID_Continue}`
* follow the running engine (Node 22.23.1 reports Unicode 17.0) while CPython
* follows its own (3.9.6 reports 13.0.0). The skew is not symmetric. A CPython
* older than the engine is the dangerous direction: a character added to either
* property since its tables (U+10570 Vithkuqi and U+1E290 Toto, 14.0; U+1E4D0
* Nag Mundari, 15.0; U+1C89 Cyrillic TJE, 16.0 — ages per `DerivedAge.txt`; all
* four are NFKC-stable and accepted here, and all four are `Cn` on that 3.9.6,
* which rejects them) is emitted bare and its tokenizer refuses the character,
* taking the whole SDK block down — the same parseability invariant
* {@link UNPRINTABLE}, {@link LONE_SURROGATE} and {@link MAX_LIST_NESTING}
* exist for. Both properties carry it: a character added only to `XID_Continue`
* passes the trailing `\p{XID_Continue}*` in a tail position and fails the same
* way — U+200C ZWNJ and U+200D ZWJ are that case, gaining `XID_Continue` in UCD
* 15.1 and absent from it in 13.0.0, 14.0.0 and 15.0.0, so `a\u{200C}b` is
* emitted bare here while `isidentifier()` is False on 3.9.6 and on 3.12.13
* (15.0.0). A CPython newer than the engine only routes a legal name to the
* subscript/`dict[str, Any]` path: less readable, still correct. The NFKC
* condition reduces to the same skew, since normalization stability guarantees
* an assigned character's normalization never changes afterwards.
*
* This predicate is not the only reader of engine tables. {@link camelCase}
* reads them at three further points — its split set, its head test, and its
* `toUpperCase()` case mapping — and this predicate's verdict gates none of
* them: a class name derived there reaches emitted text whenever any object
* shape in the tool's schema declares a `TypedDict`, including for a tool this
* predicate rejected. A tool named `zz-\u{1E4D0}x` with such parameters never
* reaches the skew here (the `-` rejects it outright) yet emits `class
* Zz\u{1E4D0}xArgs`, which that same 3.9.6 refuses — Nag Mundari arrived two
* releases after its tables. The case mapping is a separate table rather than
* an XID membership test, and it fails on names both conditions above accept:
* `\u{019B}` is XID_Start and NFKC-stable, so this predicate accepts it and
* `async def \u{019B}` compiles on 3.9.6, but Node uppercases it to
* `\u{A7DC}` — unassigned in that CPython, whose own `.upper()` is the identity
* here — and the declared `class \u{A7DC}Args` fails with `invalid
* non-printable character U+A7DC`. Closing the exposure therefore covers all
* four read points, not this predicate alone; it needs the target interpreter's
* version, which the backend reporting `language: 'python'` owns; the
* language-dispatch Agent Note records the deferral.
*
* The `ts-types` sibling keeps its own ASCII rule rather than sharing this
* one: ECMAScript identifiers are a different set (`$`) and are never
* normalized, so one predicate cannot be correct for both. ZWJ/ZWNJ are not
* part of that difference — both sets carry them on the engine's tables; what
* separates the two there is the CPython table version above.
* @param name - the raw schema field or tool name.
* @returns whether the name can be emitted bare.
*/
function isBareIdentifier(name) {
	return IDENTIFIER.test(name) && name.normalize("NFKC") === name;
}
/**
* Python hard keywords: reserved everywhere, so a tool or field named
* ``class`` or ``lambda`` is legal on the wire but not as an attribute
* (``tools.class`` would be a SyntaxError in the model program) and not as a
* class-syntax `TypedDict` field. Such a tool renders under subscript access
* and such an object degrades to ``dict[str, Any]`` — the model still reaches
* every tool and field without collisions.
* Soft keywords (``match``, ``case``, ``type``, ``_`` — the language
* reference's whole set) are deliberately ABSENT: each is special in exactly
* one syntactic position — a statement head (``match``, ``type``), a ``match``
* statement's clause head (``case``), or a pattern (``_``) — so ``match: str``
* as a field and ``async def match(...)`` as a method are both legal, and
* including them would needlessly degrade common search/regex tool fields to
* ``dict[str, Any]``. Underscore-leading names are handled separately, not
* here: a non-dunder ``__token`` name-mangles, a dunder present on
* ``object``/``type`` resolves before the proxy hook, and implicit
* special-method lookup bypasses the hook.
*/
const RESERVED = /* @__PURE__ */ new Set([
	"False",
	"None",
	"True",
	"and",
	"as",
	"assert",
	"async",
	"await",
	"break",
	"class",
	"continue",
	"def",
	"del",
	"elif",
	"else",
	"except",
	"finally",
	"for",
	"from",
	"global",
	"if",
	"import",
	"in",
	"is",
	"lambda",
	"nonlocal",
	"not",
	"or",
	"pass",
	"raise",
	"return",
	"try",
	"while",
	"with",
	"yield",
	"__debug__"
]);
/** `typing` symbols this module may emit, in the deterministic import order. */
const TYPING_ORDER = [
	"Any",
	"Literal",
	"NotRequired",
	"Protocol",
	"TypedDict"
];
/** `indent`-deep line prefix (four spaces per level to match PEP 8 output). */
function pad(indent) {
	return "    ".repeat(indent);
}
/**
* The `Cc` code points that survive the whitespace collapse in {@link describe}
* and have no printable form: the C0 controls, DEL, and the C1 controls. Only
* U+0009 to U+000D are absent, because ECMAScript `\s` already collapsed them —
* `\s` is TAB/VT/FF/SP/NBSP/ZWNBSP/Zs plus LF/CR/LS/PS, so no C1 code point is
* in it and the whole U+0080 to U+009F block reaches this rule intact. Those
* are not hypothetical input: they are what Windows-1252 bytes 0x80 to 0x9F
* (smart quotes, em dash) become when decoded as Latin-1.
* CPython rejects source containing a NUL outright
* (`SyntaxError: source code string cannot contain null bytes`), whether it
* sits in a docstring or in a comment, so one such byte anywhere in a schema
* description would make the whole generated SDK unparseable — under
* `mode: 'ptc'`, the model's only declaration of the tools. The rest are
* legal but invisible; escaping them with the same rule keeps the emitted text
* readable and the treatment uniform.
*
* The boundary is the category, not per-code-point addressability: `\xNN`
* addresses U+0000 to U+00FF, so one escape form covers `Cc` exactly. The
* invisible `Cf` formatting characters pass through by design — of them only
* U+00AD soft hyphen would fit `\xNN` at all, and escaping that one while
* U+200B ZWSP, U+200E/U+200F bidi marks, and U+2060 word joiner passed through
* would leave a rule that is neither category- nor addressability-shaped. The
* whole family is legal in both consumers, since only LF and CR terminate a
* Python string literal or a `#` comment. That set is the tokenizer's, not
* `str.splitlines()`': NEL (U+0085), LS (U+2028), and PS (U+2029) split a
* string at run time but do not end a physical line in source — measured on
* CPython 3.9.6 and 3.12.13, each accepted in both positions with the value
* round-tripping — so they are safe raw wherever they reach emitted text
* unescaped, which for all three is `JSON.stringify`, at two call sites:
* {@link pyScalar}'s literal path, and the subscript tool-name comment's own
* call, which a name carrying any of them always reaches, none being
* `XID_Continue`. The `description` path escapes NEL under the class above and
* folds LS and PS in {@link describe}'s `\s+` collapse, both being `\s`.
*/
const UNPRINTABLE = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f]/g;
/**
* Unpaired surrogate code points, escaped by {@link describe} as `\uNNNN` —
* its own form, since `\xNN` stops at U+00FF. The `u` flag is what makes this
* the LONE ones: in Unicode mode a well-formed pair is a single astral code
* point outside D800 to DFFF, so an emoji in a description survives untouched.
*
* This is the NUL case from {@link UNPRINTABLE}, not the invisible-character
* case. Python source must be UTF-8-encodable and a lone surrogate is not, so
* `compile()` raises `UnicodeEncodeError: surrogates not allowed` for one
* anywhere in the text — measured on 3.9 for a string literal and for a `#`
* comment alike. A raw or MCP tool description reaches this: `JSON.parse` on a
* wire `"\ud800"` escape yields exactly such a code point.
*/
const LONE_SURROGATE = /[\ud800-\udfff]/gu;
/**
* The collapsed one-line `description` of a schema node (byte-stable across
* formatting churn), or `undefined` when the node carries none. Every caller
* passes an object — a validated property node, the `ToolSdkSchema` itself, or
* the `{ description }` wrapper {@link docLines} synthesizes — so only the
* description field needs guarding. A description that collapses
* to nothing (empty, or whitespace only) is `undefined` too: it documents the
* node no better than an absent one, and emitting it would leave an empty
* `"""` docstring or a bare `#   ` line in the SDK. Only ECMAScript whitespace
* folds, so a description of whitespace plus one surviving control character is
* NOT absent: it collapses to that character's visible escape.
*
* Control characters left over after the whitespace collapse are rendered as
* their `\xNN` escapes (see {@link UNPRINTABLE}) and unpaired surrogates as
* their `\uNNNN` escapes (see {@link LONE_SURROGATE}); the escape's own backslash is
* emitted literally by both consumers, since {@link docLines} doubles it into a
* Python source escape and a `#` comment carries it verbatim.
*/
function describe(schema) {
	const description = schema.description;
	if (typeof description !== "string") return void 0;
	const collapsed = description.replace(/\s+/g, " ").replace(UNPRINTABLE, (char) => `\\x${char.charCodeAt(0).toString(16).padStart(2, "0")}`).replace(LONE_SURROGATE, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`).trim();
	return collapsed.length === 0 ? void 0 : collapsed;
}
/**
* One-line docstring for a tool `description`, or no lines when there is none.
* Backslashes are doubled first, every quote is escaped, and a trailing
* backslash cannot survive: a description ending in `"` or an odd backslash
* would otherwise merge with (or escape) the closing triple quote and make
* the generated block — PTC mode's only SDK — syntactically invalid Python.
*/
function docLines(description, indent) {
	const collapsed = describe({ description });
	if (collapsed === void 0) return [];
	const escaped = collapsed.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"");
	return [`${pad(indent)}"""${escaped}"""`];
}
/**
* CamelCase a name into a Python type identifier: non-identifier characters
* split words, `_` splits too (it is `XID_Continue`, so the split set names it
* explicitly), and a head that cannot start an identifier takes a `Tool`
* prefix. Unicode survives, so a `路径` field yields `路径`-based class names
* instead of collapsing to the bare prefix. A character that is not
* `XID_Continue` splits even when it is a letter, so a name whose NFKC folding
* would leave the identifier set is not carried through — the split set is the
* grammar's, not an ASCII approximation of it.
*
* The result is NFKC-normalized: these names are generated, never matched
* against a JSON key, so normalizing is free here and keeps what CPython
* compiles identical to what is emitted — unlike {@link isBareIdentifier},
* which must reject unstable names outright. Normalizing AFTER the prefix
* decision is what makes that hold at the seam the prefix creates: `Tool` +
* a combining-mark head composes there (`U+0301` gives `Tooĺ`, U+013A), so
* normalizing only the un-prefixed part would emit a name CPython compiles to
* a different symbol. The second call is idempotent on the un-prefixed arm.
*
* The split set, the head test, and `toUpperCase()` all read the engine's
* Unicode tables, so this function carries the same version skew
* {@link isBareIdentifier} documents, by paths independent of it: a class name
* derived here reaches emitted text whenever any object shape in the tool's
* schema declares a `TypedDict`, and the predicate's verdict on the tool name
* does not gate that. The case mapping is the one that can fail on a name the
* predicate accepted; the worked example is there.
* @param raw - the schema field or tool name to derive from.
* @returns a class-name segment safe to emit.
*/
function camelCase(raw) {
	const joined = raw.split(/[^\p{XID_Continue}]+|_+/u).filter((part) => part.length > 0).map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`).join("").normalize("NFKC");
	return (/^\p{XID_Start}/u.test(joined) ? joined : `Tool${joined}`).normalize("NFKC");
}
/** Class-name base cap keeping each emitted name — and total text — linear in schema depth. */
const MAX_CLASS_NAME_BASE = 120;
/**
* Deepest `list[…]` nesting emitted into one annotation before the item type
* degrades to `Any`. CPython's tokenizer rejects a logical line holding more
* than 200 simultaneously-open brackets (`MAXLEVEL`, `SyntaxError: too many
* nested parentheses`), so an array chain deeper than that would render an SDK
* block that is not valid Python at all — the same failure the docstring
* escaping in {@link docLines} exists to prevent. 180 leaves headroom for the
* few brackets an annotation can add around the chain, all of which count
* toward the same limit. Per emission site, counting brackets open at the
* chain's innermost point:
*
* - Return annotation, `async def f(self, args: X) -> chain:` — 180 `list[`
*   plus an innermost `Literal[`. The parameter list's `(` closed at the `)`
*   before the `->`, so it is NOT open here: 181.
* - TypedDict field, `field: NotRequired[chain]` — a class-body line with no
*   other open bracket, and its children start at `listDepth: 1` to reserve
*   the `NotRequired[`, so 179 `list[` plus `Literal[`: 181. Required fields
*   share that start for uniformity, spending one level of representable depth
*   on a bracket they never emit.
* - Argument annotation, `async def f(self, args: chain) -> Y:` — the `(` IS
*   still open around it: 180 `list[` plus `Literal[` plus the paren, 182, the
*   worst case. Reachable only through a raw `register()` whose `parameters`
*   is an array reached from the root through `oneOf` arms alone — the root
*   array itself, or one nested under any depth of unions, since an arm
*   inherits the enclosing depth unchanged (`A | B` opens no bracket). An
*   object ancestor takes it out of this case: its fields restart the chain at
*   the 181 site. `defineTool` compiles an object root, so the annotation is a
*   bare TypedDict class name or a one-bracket `dict[str, Any]` when that
*   object degrades — never a chain.
*
* A CPython grammar limit, not a deployment choice, so it is fixed rather than
* configurable. The sibling `ts-types` renderer needs no counterpart: nothing
* in the TypeScript grammar bounds nesting, and its SDK block is never type-
* checked. Only bracket nesting counts — a `oneOf` renders as a flat `A | B`
* chain and nested objects render as separate `class` statements, so neither
* accumulates open brackets at any depth. The invariant this cap serves is
* grammatical validity; see the `oneOf` arm in {@link renderType} for the one
* interpreter limit deliberately left uncapped.
*/
const MAX_LIST_NESTING = 180;
/**
* Cap a class-name base at {@link MAX_CLASS_NAME_BASE} (see the callers for
* why capping keeps the render linear). `slice` counts UTF-16 code units, so
* an astral character straddling the boundary would be cut in half and leave a
* lone surrogate — not an identifier character, and not even well-formed text;
* drop it rather than emit it.
*/
function capClassNameBase(base) {
	if (base.length <= MAX_CLASS_NAME_BASE) return base;
	const capped = base.slice(0, MAX_CLASS_NAME_BASE);
	return /[\uD800-\uDBFF]$/.test(capped) ? capped.slice(0, -1) : capped;
}
/**
* Reserve a unique class name from a base, suffixing `2`, `3`, … on collision.
* The base is capped at {@link MAX_CLASS_NAME_BASE} first: child class names
* derive from their parent's allocated name (`ParentChild`), so an unbounded
* schema of single-field objects would otherwise grow each name by one field
* per level and the sum of all names to Θ(depth²). Capping the base keeps each
* name — and the total emitted text — linear in depth. Collisions resume from
* the per-base counter in `state.nextClassCounter` rather than rescanning from
* `2`, so a deep chain sharing one capped base stays O(1) per allocation
* (amortized) instead of Θ(depth²) in time.
*/
function allocateClassName(base, state) {
	const capped = capClassNameBase(base);
	let name = capped;
	if (state.usedClassNames.has(name)) {
		let n = state.nextClassCounter.get(capped) ?? 2;
		while (state.usedClassNames.has(`${capped}${n}`)) n++;
		name = `${capped}${n}`;
		state.nextClassCounter.set(capped, n + 1);
	}
	state.usedClassNames.add(name);
	return name;
}
/**
* Append a child-name segment to a parent class-name base, capping the result
* at {@link MAX_CLASS_NAME_BASE}. Capping AT PROPAGATION (not only inside
* {@link allocateClassName}) keeps each level O(1): a deep `oneOf`- or
* object-chain would otherwise carry an ever-growing ConsString down the tree
* and re-materialize it (via `.length`/`.slice`) at every level — Θ(depth²).
* The bounded base plus the collision counter still yields unique names.
*
* The join is NFKC-normalized because both sides are separately normalized yet
* their concatenation need not be: a base ending in a Hangul L jamo or LV
* syllable composes with a following V or T jamo head (`가` + `ᆨ` gives `각`),
* so the emitted class name would differ from the symbol CPython compiles, and
* two byte-distinct names could fold onto one — `usedClassNames` dedupes by the
* raw bytes, so the collision counter would not see it. Normalizing costs
* O(cap + segment) per level, the same order as the `slice` it feeds. The other
* two join points need no counterpart: `Args`/`Output` start with `A`/`O` and
* {@link allocateClassName}'s suffix is digits, none of which compose backwards.
*/
function childClassName(base, segment) {
	return capClassNameBase(`${base}${segment}`.normalize("NFKC"));
}
/**
* Render one validated scalar as Python literal text (`True`/`False`,
* JSON-quoted strings, bare numbers). `null` cannot reach here: the `null`
* type renders directly as `None`, and the unified validator rejects a null
* `const`/`enum` entry on every other scalar type.
*
* A beyond-safe-range integral number takes `BigInt` digits rather than
* `String`: Python integers are arbitrary-precision, so the emitted digits ARE
* the value the model programs against, and `String` can give a different
* integer than the double holds (`2 ** 60` prints the rounded `...847000`, not
* the exact `...846976`) or no integer literal at all (`1e21` prints `1e+21`).
* `String`'s rounding is not a bug in it: `Number::toString` emits the shortest
* decimal string that re-reads to the same double, then pads to the exponent
* with zeros (1 significant digit for `1e20`, 16 for `2 ** 60`) — and when the
* shortest string is shorter than the double's exact value, those padded digits
* name an integer no double holds. Passing one back would have to cross the
* argument boundary as a JSON number — a double again — so the SDK would
* document a value no program can pass. `BigInt` needs no case split: where
* `String` is already exact (`2 ** 53`, `1e20`) the two agree byte for byte,
* and where it is not, `BigInt` is the exact one. The TS flavor needs no
* counterpart at all: its literal is re-read by a JS parser back into the same
* double.
*
* `JSON.stringify` is also what keeps this path's output parseable, and it is
* the only thing that does. It covers both classes of hazard: the two kinds of
* code point CPython refuses anywhere in source — NUL among the C0 controls,
* and the whole D800–DFFF unpaired-surrogate block, escaped under ES2019
* well-formed stringification, which the engines range guarantees — and the
* ones that break this line in particular, a bare `"` closing the literal
* early, a trailing odd backslash eating the closing quote, and a bare LF/CR
* ending it before its terminator. The `description` path carries
* {@link UNPRINTABLE} and {@link LONE_SURROGATE} because nothing quotes it,
* and folds newlines in {@link describe}.
*
* That leans on a coincidence worth naming: every escape `JSON.stringify` can
* emit (`\"`, `\\`, `\b`, `\f`, `\n`, `\r`, `\t`, `\uXXXX`) is also a Python
* escape denoting the same character, so the emitted `Literal[...]` both
* parses and decodes back to the value the schema declared. DEL, the C1
* controls (NEL among them), and LS/PS (U+2028/U+2029) do reach it raw —
* legal but invisible, byte-for-byte as in the TS flavor; escaping them is a
* both-flavors change. Those last three are legal here for the reason
* {@link UNPRINTABLE} records: they are `str.splitlines()` boundaries, not
* tokenizer line terminators. The subscript tool-name comment quotes its name
* through its own call to the same `JSON.stringify`, never through this
* function, and inherits both halves — escapes and pass-throughs alike.
*/
function pyScalar(value) {
	if (value === true) return "True";
	if (value === false) return "False";
	if (typeof value === "string") return JSON.stringify(value);
	if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value)) return BigInt(value).toString();
	return String(value);
}
/**
* Render a validated scalar `const`/`enum` as `Literal[...]`, falling back to
* the broad type. Deliberately deviates from PEP 586, which restricts `Literal`
* parameters to int/bool/str/bytes/enum/None: a non-integral number
* `const`/`enum` emits a float literal (`Literal[1.5]`) a strict checker would
* reject. An integral one does not deviate — {@link pyScalar} emits int digits,
* including for the beyond-safe-range values it widens through `BigInt`, and
* PEP 586 admits int parameters. Harmless either way — the stub is advisory
* prompt text, only required to parse — and keeping the exact value
* communicates the constraint to the model.
*/
function renderConstrainedScalar(node, broad, state) {
	if (node.const !== void 0) {
		state.typing.add("Literal");
		return `Literal[${pyScalar(node.const)}]`;
	}
	if (node.enum !== void 0) {
		state.typing.add("Literal");
		return `Literal[${node.enum.map(pyScalar).join(", ")}]`;
	}
	return broad;
}
/**
* Map one JSON-Schema node to a Python type expression, threading `state` to
* collect the `TypedDict` declarations and `typing` symbols a full render
* needs. `className` is the name to give an object node with properties (and
* the prefix for its nested objects). Handles every unified schema construct —
* `oneOf` (→ `X | Y`), `const`/`enum` (→ `Literal[...]`), `integer` (→ `int`),
* `null` (→ `None`) — and degrades an unsupported or malformed schema to `Any`
* without throwing, the same trusted-after-validation stance as the sibling
* {@link ./ts-types.ts | ts-types} renderer. {@link jsonSchemaToPy} is the
* context-free entry point; this is the collecting core.
*/
function renderType(schema, className, state) {
	const newFrame = (schema, className, listDepth) => ({
		schema,
		className,
		phase: "start",
		listDepth,
		children: [],
		childIndex: 0,
		childTypes: [],
		entries: []
	});
	try {
		assertSupportedJsonSchema(schema);
		const frames = [newFrame(schema, className, 0)];
		let result;
		const finish = (type) => {
			frames.pop();
			const parent = frames.at(-1);
			if (parent === void 0) result = type;
			else parent.childTypes.push(type);
		};
		while (frames.length > 0) {
			const frame = frames.at(-1);
			/* v8 ignore next -- the loop condition guarantees a current frame. */
			if (frame === void 0) break;
			if (frame.phase === "children") {
				if (frame.childIndex < frame.children.length) {
					const child = frame.children[frame.childIndex];
					/* v8 ignore next -- childIndex is bounded by children.length. */
					if (child === void 0) throw new Error("missing python render child");
					frame.childIndex++;
					frames.push(newFrame(child.schema, child.className, child.listDepth));
					continue;
				}
				if (frame.kind === "oneOf") {
					let union = "";
					for (const [index, childType] of frame.childTypes.entries()) union = index === 0 ? childType : `${union} | ${childType}`;
					finish(union);
					continue;
				}
				if (frame.kind === "array") {
					/* v8 ignore next -- the ?? arm needs a childless array frame, which start never builds. */
					finish(`list[${frame.childTypes[0] ?? "Any"}]`);
					continue;
				}
				const node = frame.node;
				const name = frame.allocated;
				/* v8 ignore next -- typeddict frames always set node and allocated at start. */
				if (node === void 0 || name === void 0) throw new Error("missing typeddict frame state");
				const required = new Set(node.required);
				const lines = [`class ${name}(TypedDict):`];
				for (let index = 0; index < frame.entries.length; index++) {
					const entry = frame.entries[index];
					const fieldType = frame.childTypes[index];
					/* v8 ignore next -- entries and childTypes correspond one-to-one. */
					if (entry === void 0 || fieldType === void 0) throw new Error("missing typeddict field type");
					const [field, fieldSchema] = entry;
					const description = describe(fieldSchema);
					if (description !== void 0) lines.push(`${pad(1)}# ${description}`);
					if (required.has(field)) lines.push(`${pad(1)}${field}: ${fieldType}`);
					else {
						state.typing.add("NotRequired");
						lines.push(`${pad(1)}${field}: NotRequired[${fieldType}]`);
					}
				}
				if (node.additionalProperties !== false) lines.push(`${pad(1)}# Additional keys beyond those declared are allowed.`);
				if (lines.length === 1) lines.push(`${pad(1)}pass`);
				state.classes.push(lines.join("\n"));
				finish(name);
				continue;
			}
			frame.phase = "children";
			const node = frame.schema;
			if (node.oneOf !== void 0) {
				frame.kind = "oneOf";
				frame.children = node.oneOf.map((branch, index) => ({
					schema: branch,
					className: childClassName(frame.className, `${index + 1}`),
					listDepth: frame.listDepth
				}));
				continue;
			}
			if (node.type === void 0) {
				state.typing.add("Any");
				finish("Any");
				continue;
			}
			switch (node.type) {
				case "string":
					finish(renderConstrainedScalar(node, "str", state));
					break;
				case "number":
					finish(renderConstrainedScalar(node, "float", state));
					break;
				case "integer":
					finish(renderConstrainedScalar(node, "int", state));
					break;
				case "boolean":
					finish(renderConstrainedScalar(node, "bool", state));
					break;
				case "null":
					finish("None");
					break;
				case "array":
					if (node.items === void 0) {
						state.typing.add("Any");
						finish("list[Any]");
						break;
					}
					if (frame.listDepth >= MAX_LIST_NESTING) {
						state.typing.add("Any");
						finish("Any");
						break;
					}
					frame.kind = "array";
					frame.children = [{
						schema: node.items,
						className: frame.className,
						listDepth: frame.listDepth + 1
					}];
					break;
				case "object": {
					const entries = Object.entries(node.properties ?? {});
					if (className === "" || !entries.every(([name]) => isBareIdentifier(name) && !RESERVED.has(name) && !(name.startsWith("__") && !name.endsWith("__")))) {
						state.typing.add("Any");
						finish("dict[str, Any]");
						break;
					}
					if (entries.length === 0 && node.additionalProperties !== false) {
						state.typing.add("Any");
						finish("dict[str, Any]");
						break;
					}
					frame.kind = "typeddict";
					frame.node = node;
					frame.allocated = allocateClassName(frame.className, state);
					state.typing.add("TypedDict");
					frame.entries = entries;
					/* v8 ignore next -- allocated is always set before children are built. */
					frame.children = entries.map(([field, child]) => ({
						schema: child,
						className: childClassName(frame.allocated ?? "", camelCase(field)),
						listDepth: 1
					}));
					break;
				}
				/* v8 ignore next 4 -- assertSupportedJsonSchema narrowed this closed type union. */
				default:
					state.typing.add("Any");
					finish("Any");
			}
		}
		/* v8 ignore next -- every root frame produces one expression. */
		return result ?? "Any";
	} catch {
		state.typing.add("Any");
		return "Any";
	}
}
/** The fixed model-facing usage contract rendered above the declarations. */
const SDK_INSTRUCTIONS = `## Writing code for run_code

\`run_code\` takes two required arguments: \`code\` — the body of an async Python function (top-level \`await\` and \`return\` both work) — and \`description\`, a short summary of what the program does. At run time exactly two of the names declared below are bound: \`tools\` and \`ToolCallError\`. Everything else is a STATIC STUB describing argument and return types — in particular the \`TypedDict\` classes do NOT exist at run time, so build arguments as plain \`dict\`/\`list\` JSON values: \`await tools.name({"field": 1})\`, never \`FooArgs(field=1)\`, which raises \`NameError\`. Inside the program:

- Call tools as \`await tools.name(args)\` — subscript access for exotic, reserved, or underscore-leading names: \`await tools["my-tool"](args)\`. Every call resolves to the tool's typed canonical JSON value (each method's return type below). Tool arguments must be lossless JSON.
- A FAILED tool call raises \`ToolCallError\`, whose \`toolName\` identifies the failed tool and whose message is human-readable — wrap in \`try/except\` to handle and continue.
- Independent read-only calls MAY overlap under \`asyncio.gather\` (safe calls run concurrently; mutating calls run alone, in submission order). Sequence dependent work with \`await\`.
- Emit the run's answer with \`print(...)\` and/or a top-level \`return <value>\`; the returned value must be lossless JSON. Only what you print and return is program output. A successful tool result containing an image is attached after the run so you can inspect it on the next step; every other intermediate result stays out of the conversation, so extract just what you need.

The available tools:`;
/**
* Render the full `tools:sdk` prompt section under `runtime.language ===
* 'python'`: the Python-flavored usage instructions plus one named `TypedDict`
* per tool argument or output object (and per nested object) and one awaitable
* method per visible tool on a `Tools` protocol — typed args in, the tool's
* canonical output value out — with a `tools: Tools` singleton the model calls
* into. The `typing` import line lists exactly the symbols the render used.
* Deterministic — tools are emitted in lexicographic name order, and class
* declarations precede the protocol in that same order (nested classes before
* the parent that references them), so an unchanged tool set produces
* byte-identical text across assemblies. The sort is not a total order on
* byte-equal names, so two schemas sharing a name would render in argument
* order; the caller's visible-capability map is keyed by name, so the input
* never carries a duplicate.
* @param schemas - the tool schemas plus canonical output schemas to declare
*   (the caller excludes `run_code` itself).
* @returns the complete section text.
*/
function renderToolsSdkPy(schemas) {
	const sorted = [...schemas].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
	const state = {
		classes: [],
		usedClassNames: /* @__PURE__ */ new Set(),
		nextClassCounter: /* @__PURE__ */ new Map(),
		typing: /* @__PURE__ */ new Set(["Protocol"])
	};
	const members = [];
	let statements = 0;
	for (const schema of sorted) {
		const argType = renderType(schema.parameters, `${camelCase(schema.name)}Args`, state);
		const outputType = renderType(schema.output, `${camelCase(schema.name)}Output`, state);
		if (isBareIdentifier(schema.name) && !RESERVED.has(schema.name) && !schema.name.startsWith("_")) {
			const doc = docLines(schema.description, 2);
			members.push(doc.length > 0 ? `${pad(1)}async def ${schema.name}(self, args: ${argType}) -> ${outputType}:` : `${pad(1)}async def ${schema.name}(self, args: ${argType}) -> ${outputType}: ...`);
			members.push(...doc);
			statements += 1;
		} else {
			members.push(`${pad(1)}# tools[${JSON.stringify(schema.name)}](args: ${argType}) -> ${outputType}`);
			const description = describe(schema);
			if (description !== void 0) members.push(`${pad(1)}#   ${description}`);
		}
	}
	const body = (statements > 0 ? members : [`${pad(1)}pass`, ...members]).join("\n");
	const imports = TYPING_ORDER.filter((symbol) => state.typing.has(symbol));
	const classBlock = state.classes.length > 0 ? `${state.classes.join("\n\n")}\n\n` : "";
	return `${SDK_INSTRUCTIONS}\n\n\`\`\`python\n${`from typing import ${imports.join(", ")}\n\nclass ToolCallError(Exception):
    toolName: str\n\n${classBlock}class Tools(Protocol):\n${body}\n\ntools: Tools`}\n\`\`\``;
}
/**
* Tool registry, model presentation modes, and pre/guard/around/post/result
* execution pipeline.
* @module @deepseek-ai/dsh-tools
*/
/**
* Language → SDK-section renderer. The registry looks up the loaded
* `ctx.ptcRuntime.language` in this table when assembling the `tools:sdk`
* section under a non-native mode; a runtime whose language is not a key
* fails the assembly loudly (same idiom as `toolOrder` violations). Adding a
* new backend language is three parallel edits — a {@link PtcSdkLanguage}
* member, an entry here, and a `RUN_CODE_FLAVORS` entry in `ptc.ts` for
* its `run_code` schema strings — plus the renderer function this table points
* at. The `satisfies` clause pins this table's key set to that union, which
* the flavor table is checked against too, so any of the three left out is a
* typecheck failure. What no check reaches is the prose that names the values
* instead of deriving them: the seam's `dsh-ptc-runtime` README pair, its
* `PtcRuntime.language` JSDoc, and `docs/subsystems/ptc-runtime.md`
* with its zh pair, plus this package's own README pair and the
* {@link Config.mode} JSDoc.
*/
/**
* The model-facing statement of the `ptc` collapse. Names the consequence
* (the call fails) and the route (inside the program), because a rule the
* model can only discover by being denied is one it corrects too late.
*/
const PTC_ONLY_INSTRUCTION = `\`${RUN_CODE_NAME}\` is the only tool you can call directly — a tool call naming any other tool fails. Reach every tool the SDK declares below from inside the program.`;
const SDK_RENDERERS = {
	typescript: renderToolsSdk,
	python: renderToolsSdkPy
};
/**
* Scheduler entry point omitted from the generated named service API.
* @internal
*/
const TOOL_RUNTIME_SCHEDULER = Symbol("@deepseek-ai/dsh-tools.scheduler");
/** Canonical error code for cancellation after a tool body was invoked. */
const TOOL_ABORTED = "ABORTED";
/** Canonical error code for cancellation before a tool body was invoked. */
const TOOL_ABORTED_BEFORE_DISPATCH = "ABORTED_BEFORE_DISPATCH";
/**
* Thrown (internally) when the model requests a tool that isn't registered.
* Extends {@link HarnessError} (`code: 'UNKNOWN_TOOL'`) so an unknown-tool
* failure is as routable as a tool-thrown one — retry/sandbox/replay code can
* distinguish it from a tool body's own error.
*/
var ToolNotFoundError = class extends HarnessError {
	/**
	* @param toolName - the name the caller asked for.
	* @param reachableFrom - how the model reaches this tool instead, when the
	*   name IS visible and only the presentation denies calling it directly.
	*   Omitted for a name that is registered nowhere.
	*/
	constructor(toolName, reachableFrom) {
		super(reachableFrom === void 0 ? `unknown tool "${toolName}"` : `unknown tool "${toolName}": ${reachableFrom}`, "UNKNOWN_TOOL");
		this.name = "ToolNotFoundError";
	}
};
/** Thrown when a tool body or post-policy value violates its declared output. */
var ToolOutputError = class extends HarnessError {
	/** Schema/value violations in validation order. */
	violations;
	constructor(toolName, violations) {
		super(`tool "${toolName}" returned invalid output: ${violations.join("; ")}`, "INVALID_TOOL_OUTPUT");
		this.name = "ToolOutputError";
		this.violations = violations;
	}
};
/** Convert one projector exception into the canonical invalid-output failure. */
function projectionError(toolName, projector, error) {
	return new ToolOutputError(toolName, [`output.${projector} failed: ${errorMessage(error)}`]);
}
/** Snapshot one projector result before later durable-result materialization. */
function snapshotProjection(toolName, projector, candidate) {
	try {
		const detached = snapshotJsonValue(candidate);
		if (detached === void 0) throw new ToolOutputError(toolName, [`output.${projector} returned non-lossless JSON`]);
		return detached;
	} catch (error) {
		if (error instanceof ToolOutputError) throw error;
		throw projectionError(toolName, projector, error);
	}
}
/** Snapshot one body or policy value into the canonical invalid-output failure class. */
function snapshotToolValue(toolName, candidate) {
	try {
		const detached = snapshotJsonValue(candidate);
		if (detached === void 0) throw new ToolOutputError(toolName, ["value is not lossless JSON"]);
		return detached;
	} catch (error) {
		if (error instanceof ToolOutputError) throw error;
		throw new ToolOutputError(toolName, [`value snapshot failed: ${errorMessage(error)}`]);
	}
}
/**
* Best-effort human-readable message from an arbitrary thrown value: Error
* instances use `.message`; non-Error objects with a string `message`
* property (e.g. `throw { message: 'denied' }`) use it too; everything else
* is stringified.
*/
function errorMessage(error) {
	try {
		if (error instanceof Error) return error.message;
		if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
		return String(error);
	} catch {
		return "<unprintable thrown value>";
	}
}
/** Derive one failure message from policy feedback without changing its rendered blocks. */
function failureMessageFromContent(content) {
	const text = content.map((block) => block.type === "text" ? block.text : `[${block.type} content]`).join("\n");
	return text.length > 0 ? text : "tool result blocked by post-execute policy";
}
/** Snapshot and freeze one durable tool-result projection or reject lossy data. */
function materializePresentation(candidate) {
	const detached = snapshotJsonValue(candidate);
	if (detached === void 0) throw new TypeError("tool result must be losslessly JSON-serializable");
	return deepFreeze(detached);
}
/** Structured `{ name, code }` for a thrown HarnessError, else undefined. */
function errorInfo(error) {
	try {
		return error instanceof HarnessError ? {
			name: error.name,
			code: error.code
		} : void 0;
	} catch {
		return;
	}
}
/** One scope's complete tool-registry contribution. */
var ToolLayer = class {
	tools;
	restrictions = new AnonymousEntries();
	guards = new AnonymousEntries();
	/**
	* Presentation this scope's agent declared for itself, shadowing the
	* deployment default. One cell rather than an entry table: two answers to
	* "which form does the model see" is a contradiction, not a merge.
	*/
	mode;
	constructor(scope) {
		this.tools = new NamedEntries((name) => /* @__PURE__ */ new Error(scope === void 0 ? `tool "${name}" is already registered (for a per-agent variant, register through that agent's \`agent.ctx\` instead)` : `tool "${name}" is already registered in this scope`));
	}
	/** Whether every contribution table in this aggregate layer is empty. */
	isEmpty() {
		return this.tools.isEmpty() && this.restrictions.isEmpty() && this.guards.isEmpty() && this.mode === void 0;
	}
	/** Whether every compiled restriction in this layer admits a global tool name. */
	admits(name) {
		for (const filter of this.restrictions.values()) if (filter.allow !== void 0 && !filter.allow.has(name) || filter.deny !== void 0 && filter.deny.has(name)) return false;
		return true;
	}
	/** First monotonic denial from this layer's live guard registrations. */
	guardReason(exec) {
		for (const guard of this.guards.values()) {
			const reason = guard(exec);
			if (reason !== void 0) return reason;
		}
	}
};
/** Resolve the run_code overlap cap at the owning config boundary (direct construction bypasses the Loader schema). */
function resolveMaxParallelSubCalls(value) {
	const maxParallelSubCalls = value ?? 10;
	if (!Number.isInteger(maxParallelSubCalls) || maxParallelSubCalls < 1) throw new Error("maxParallelSubCalls must be a positive integer");
	return maxParallelSubCalls;
}
/**
* Tool registry and execution pipeline. Scoped registrations shadow globals;
* one visibility resolver feeds presentation, lookup, and dispatch.
*/
var ToolRuntime = class extends Service {
	static inject = ["systemPrompt"];
	static Config = z.object({
		mode: z.union([
			"native",
			"ptc",
			"both"
		]).default("native"),
		maxParallelSubCalls: z.natural().min(1).default(10)
	});
	/** Internal staged view consumed by `dsh-agent-loop`'s parallel scheduler. */
	[TOOL_RUNTIME_SCHEDULER] = {
		prepare: (exec) => this.prepareScheduledExecution(exec),
		dispatch: (exec) => this.dispatchScheduledExecution(exec),
		finalize: (exec, result) => this.finalizeScheduledExecution(exec, result),
		finish: (exec, result) => this.finishScheduledExecution(exec, result)
	};
	/** Context deferred by a running tool body, keyed by its scheduler-owned execution. */
	deferredContexts = /* @__PURE__ */ new WeakMap();
	/** Executions whose tool body declared the current turn complete. */
	concludingExecutions = /* @__PURE__ */ new WeakSet();
	/** Original caller cancellation, kept outside the wrapper-mutable execution object. */
	cancellationStates = /* @__PURE__ */ new WeakMap();
	/** Definition-owned final content transform snapshotted before policy begins. */
	contentFinalizers = /* @__PURE__ */ new WeakMap();
	/** Execution-prepared content installed before post-execute policy. */
	contentProjectors = /* @__PURE__ */ new WeakMap();
	layers = new ScopedLayers((scope) => new ToolLayer(scope), () => {
		this.ctx.emit("tools/change");
	});
	/** Presentation for scopes that declare none; {@link presentAs} shadows it per scope. */
	defaultMode;
	maxParallelSubCalls;
	/**
	* Reserved presentation transport, kept outside the filterable registration
	* layers. Built on first need rather than at construction: which agents run
	* a PTC mode is no longer known when the service is constructed, and the
	* transport is stateless beyond its closures over `this`.
	*/
	ptcTransport;
	constructor(ctx, config = {}) {
		super(ctx, "tools");
		this.defaultMode = config.mode ?? "native";
		this.maxParallelSubCalls = resolveMaxParallelSubCalls(config.maxParallelSubCalls);
		ctx.systemPrompt.tools((context) => this.wireSchemas(context.scope));
		if (this.defaultMode !== "native") {
			ctx.systemPrompt.section(this.collapseSection());
			ctx.systemPrompt.section(this.sdkSection());
		}
	}
	/**
	* The prompt statement of the `ptc` executor collapse, registered wherever
	* {@link sdkSection} is and rendering empty outside an effective `ptc`.
	*
	* Every tool contributes its own guidance section naming its tool, none of
	* them qualify how that tool is reached, and they all render before the SDK.
	* Without this the model reads a catalog of tools it is told to use and no
	* statement that only `run_code` may be called, so it emits a native call,
	* receives `UNKNOWN_TOOL` for a tool the prompt just declared, and concludes
	* the deployment is inconsistent. Its order places the rule before that
	* guidance rather than after it.
	*
	* `both` renders empty: native calls do execute there, so the rule is false.
	* @returns the section registration.
	*/
	collapseSection() {
		return {
			name: "tools:ptc-only",
			order: this.ctx.systemPrompt.getSectionOrder("PTC_ONLY"),
			text: (context) => this.modeFor(context.scope) === "ptc" ? PTC_ONLY_INSTRUCTION : ""
		};
	}
	/**
	* The generated-SDK prompt section, registered globally by a PTC mode
	* deployment and per scope by {@link presentAs}.
	*
	* The body regenerates from the CALLING scope, and renders empty for an
	* agent presenting natively — an agent that opted out under a PTC mode
	* deployment still sees the global registration, and an empty section is
	* dropped from the rendered prompt.
	* @returns the section registration.
	*/
	sdkSection() {
		return {
			name: "tools:sdk",
			order: this.ctx.systemPrompt.getSectionOrder("TOOLS_SDK"),
			interpolate: false,
			text: (context) => {
				const mode = this.modeFor(context.scope);
				if (mode === "native") return "";
				const runtime = this.requirePtcRuntime(mode);
				const render = SDK_RENDERERS[runtime.language];
				/* v8 ignore next -- requirePtcRuntime rejects an unknown language before this runs. */
				if (render === void 0) throw new Error(`dsh-tools: no SDK renderer for ${runtime.language}`);
				return render(this.sdkSchemas(context.scope));
			}
		};
	}
	/**
	* The presentation one scope's agent sees: its own declaration, else the
	* deployment default.
	* @param scope - the calling agent, or undefined for the global view.
	* @returns the resolved presentation mode.
	*/
	modeFor(scope) {
		const layers = this.layers.chainLayers(scope);
		for (let index = layers.length - 1; index >= 0; index -= 1) {
			const mode = layers[index]?.mode;
			if (mode !== void 0) return mode;
		}
		return this.defaultMode;
	}
	/**
	* The reserved `run_code` transport, built on first need.
	*
	* It never enters the global layer: per-agent restrictions must not remove
	* it, and a scoped registration must not shadow it. The visibility resolver
	* appends it after resolving the filterable global/scoped capability layers,
	* and only for scopes whose mode actually presents it.
	* @returns the shared transport definition.
	*/
	requirePtcTransport() {
		this.ptcTransport ??= createRunCodeTool(this, {
			requireRuntime: () => this.requirePtcRuntime(this.defaultMode),
			peekApprover: () => this.ctx.get("approval"),
			resolveSandboxPolicy: (exec) => {
				const policy = this.ctx.get("sandboxPolicy");
				if (policy === void 0) throw new Error("dsh-tools: confined PTC runtime requires sandboxPolicy");
				return policy.resolve(exec.agent === void 0 ? {} : { session: exec.agent.session });
			},
			peekRuntime: () => this.ctx.get("ptcRuntime"),
			maxParallel: this.maxParallelSubCalls,
			shapeDispatchLog: (dispatch) => this.shapeDispatchLog(dispatch)
		});
		return this.ptcTransport;
	}
	/**
	* Present the calling scope's tools in `mode` instead of the deployment
	* default. Nearest scope on the chain wins, so a preset's standing
	* declaration covers every agent joined under it.
	*
	* Scoped only, and one declaration per scope: this is how an agent preset
	* composes PTC mode agents beside native ones in the same process, and a
	* process-global override would be the `mode` config field instead.
	* @param mode - the presentation the covered agents' models see.
	* @returns the exact disposer that restores the deployment default.
	*/
	presentAs(mode) {
		const ctx = this.ctx;
		if (scopeOf(ctx) === void 0) throw new Error("tools.presentAs() requires a scoped context (agent.ctx): a context-global presentation is the `mode` config field on the tools row");
		return ctx.effect(function* () {
			yield this.layers.effect(ctx, (layer) => {
				if (layer.mode !== void 0) throw new Error(`tools.presentAs("${mode}") conflicts with "${layer.mode}" already declared for this scope; one composition selects one presentation`);
				layer.mode = mode;
				return () => {
					layer.mode = void 0;
				};
			}, { label: "tools.presentAs()" });
			if (mode !== "native") {
				yield ctx.systemPrompt.section(this.collapseSection());
				yield ctx.systemPrompt.section(this.sdkSection());
			}
		}.bind(this), "tools.presentAs()");
	}
	/**
	* Build one scope's wire schemas and names for prompt-order validation.
	* Restrictions do not make known tools invalid, but a mode collapse does.
	*/
	wireSchemas(scope) {
		const view = this.view(scope);
		const mode = this.modeFor(scope);
		if (mode === "native") return {
			schemas: [...view.visible.values()].map((definition) => this.schemaOf(definition, false)),
			knownNames: [...view.knownNames]
		};
		this.requirePtcRuntime(mode);
		const schemas = [...view.visible.values()].map((definition) => this.schemaOf(definition, false));
		if (mode === "ptc") return {
			schemas: schemas.filter((schema) => schema.name === RUN_CODE_NAME),
			knownNames: [RUN_CODE_NAME]
		};
		return {
			schemas,
			knownNames: [...view.knownNames, RUN_CODE_NAME]
		};
	}
	/**
	* Resolve the PTC runtime or throw the actionable misconfiguration error.
	* Read at use time (assembly / run_code execution), NOT via static
	* `inject`: an inject entry would hold `ctx.tools` — and every tool plugin
	* behind it — hostage to a PTC runtime existing even under `mode:
	* 'native'`.
	*
	* Assembly and `run_code` execution read separately, so the language is not
	* bound to a request. Harmless while one published backend exists — both
	* reads return the same flavor — but a reload that swapped in a second
	* language between them would hand a program written against one SDK to the
	* other. Binding it is deferred until a second backend ships (the first
	* point it is testable).
	*/
	requirePtcRuntime(mode) {
		const runtime = this.ctx.get("ptcRuntime");
		if (!runtime) throw new Error(`dsh-tools: mode "${mode}" requires a PTC runtime — load a ctx.ptcRuntime implementation (e.g. @deepseek-ai/dsh-ptc-runtime-node) or set tools mode to "native"`);
		if (!Object.hasOwn(SDK_RENDERERS, runtime.language)) {
			const known = Object.keys(SDK_RENDERERS).map((name) => JSON.stringify(name)).join(", ");
			throw new Error(`dsh-tools: no SDK renderer registered for runtime language ${JSON.stringify(runtime.language)} (known: ${known})`);
		}
		return runtime;
	}
	/**
	* Register globally or in the calling agent scope. Scoped tools shadow
	* globals; duplicates within one layer and the reserved `run_code` name fail.
	* @param definition - tool schema, execution, and optional finalization/presentation callbacks.
	* @returns the exact disposer that unregisters the tool.
	*/
	register(definition) {
		const name = definition.name;
		const output = definition.output;
		if (output === void 0 || typeof output !== "object" || typeof output.render !== "function" || output.presentationMeta !== void 0 && typeof output.presentationMeta !== "function") throw new TypeError(`tool "${name}" must declare output { schema, render, presentationMeta? }`);
		assertSupportedJsonSchema(output.schema);
		const timeoutMs = definition.timeoutMs;
		if (timeoutMs !== void 0 && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) throw new TypeError(`tool "${name}" timeoutMs must be a positive finite number`);
		if (name === "run_code") throw new Error(`tool name "${RUN_CODE_NAME}" is reserved for the PTC mode presentation transport and cannot be registered or shadowed`);
		return this.layers.effect(this.ctx, (layer) => layer.tools.insert(name, definition), { label: "tools.register()" });
	}
	/**
	* Restrict global tools for the calling agent scope. Empty filters, unknown
	* names, scope-local names, and reserved transport names fail. Restrictions
	* intersect; scoped registrations remain visible.
	* @param filter - global-tool mask: `allow` (keep only) and/or `deny` (remove).
	* @returns the exact disposer that lifts this restriction.
	*/
	restrict(filter) {
		const scope = scopeOf(this.ctx);
		if (scope === void 0) throw new Error("tools.restrict() requires a scoped context (agent.ctx): a context-global restriction would mask every agent — deny the tool for the intended agent instead");
		const allow = filter.allow;
		const deny = filter.deny;
		if (allow === void 0 && deny === void 0) throw new Error("tools.restrict({}) is a no-op: pass `allow` and/or `deny` (an empty filter is almost always a materialized-empty-config bug)");
		const compiled = {
			...allow !== void 0 ? { allow: new Set(allow) } : {},
			...deny !== void 0 ? { deny: new Set(deny) } : {}
		};
		if ([...allow ?? [], ...deny ?? []].includes("run_code")) throw new Error(`tools.restrict() cannot name reserved PTC mode presentation transport "${RUN_CODE_NAME}"; restrict end-capability tools instead`);
		const known = this.view(scope).restrictableNames;
		const unknown = [...allow ?? [], ...deny ?? []].filter((name) => !known.has(name));
		if (unknown.length > 0) throw new Error(`tools.restrict() names unknown global tool${unknown.length > 1 ? "s" : ""} ${unknown.map((n) => `"${n}"`).join(", ")}; known global tools: ${[...known].sort().join(", ") || "(none)"}`);
		return this.layers.effect(this.ctx, (layer) => layer.restrictions.append(compiled), { label: "tools.restrict()" });
	}
	/**
	* Register a monotonic guard after the extensible `tools/pre-execute`
	* waterfall. A plain-context guard applies globally; one registered through
	* `agent.ctx` applies only to that agent. Any matching guard may deny by
	* returning a reason, while no guard can force-allow a call another guard
	* denied. The exact effect disposer is returned for ordered ownership and
	* HMR cleanup.
	* @param guard - synchronous check; a returned string denies the execution.
	* @returns the exact disposer that unregisters the guard.
	*/
	guard(guard) {
		return this.layers.effect(this.ctx, (layer) => layer.guards.append(guard), {
			label: "tools.guard()",
			notify: false
		});
	}
	/** First monotonic denial from the global then the scope chain's guard layers, farthest first. */
	guardReason(exec) {
		const globalReason = this.layers.global.guardReason(exec);
		if (globalReason !== void 0) return globalReason;
		if (exec.agent === void 0) return void 0;
		for (const layer of this.layers.chainLayers(exec.agent)) {
			const reason = layer.guardReason(exec);
			if (reason !== void 0) return reason;
		}
	}
	/**
	* Resolve every registry fact one scope needs in one layer traversal. The
	* visible map applies restrictions to the INHERITED surface, then the
	* scope's own registrations and the reserved presentation transport; the
	* other sets retain the pre-restriction facts needed by restriction and
	* prompt-order validation.
	*
	* A restriction filters what a scope inherits — the global layer and every
	* ancestor layer on its chain — and never what its OWN layer registers.
	* That exemption is what a per-child capability filter has to keep intact:
	* the delegation runtime registers a child's structured-output tool into the
	* child's own layer, and a filter naming the capabilities the child may use
	* must not strip the machinery it answers through.
	*
	* Reading the exempt set as "the global layer" instead of "not mine" held
	* only while every model-facing tool sat in the host composition. Once
	* presets moved them onto the agent plane they became an ANCESTOR
	* contribution, so a child's filter silently stopped constraining anything
	* it was given.
	* @param scope - the viewing scope (the agent), or undefined for the global view.
	* @returns the complete derived view for that scope.
	*/
	view(scope) {
		const layers = this.layers.chainLayers(scope);
		const own = this.layers.peek(scope);
		const inherited = new Map(this.layers.global.tools.entries());
		for (const layer of layers) {
			if (layer === own) continue;
			for (const [name, definition] of layer.tools.entries()) inherited.set(name, definition);
		}
		const visible = /* @__PURE__ */ new Map();
		const knownNames = /* @__PURE__ */ new Set();
		const restrictableNames = /* @__PURE__ */ new Set();
		for (const [name, definition] of inherited) {
			knownNames.add(name);
			restrictableNames.add(name);
			if (layers.every((layer) => layer.admits(name))) visible.set(name, definition);
		}
		if (own !== void 0) for (const [name, definition] of own.tools.entries()) {
			knownNames.add(name);
			visible.set(name, definition);
		}
		if (this.modeFor(scope) !== "native") visible.set(RUN_CODE_NAME, this.requirePtcTransport());
		return {
			visible,
			knownNames,
			restrictableNames
		};
	}
	/**
	* Look up a tool as one scope sees it (scoped
	* shadows global; a restricted-away global reads as absent). Presenters pass
	* the calling agent so the rendered card matches the definition that
	* actually executed.
	* @param name - the tool name as registered.
	* @param scope - the viewing scope (the agent); omitted = the global view.
	* @returns the definition the scope resolves, or undefined when none is visible.
	*/
	get(name, scope) {
		return this.view(scope).visible.get(name);
	}
	/**
	* Resolve the definition that MAY EXECUTE for a call, applying the mode
	* collapse at the operation boundary that owns it. The registry view
	* (`get`) is presentation-agnostic; here a MODEL-DIRECT call under `ptc`
	* may only name the reserved `run_code` transport, while a nested
	* sub-dispatch (a `parent` token set — the `run_code` SDK calling a tool
	* it bound) may call any visible tool. Denial surfaces as `UNKNOWN_TOOL`
	* through the executor, matching an absent definition.
	* @param name - the tool name as registered.
	* @param scope - the viewing scope (the agent); omitted = the global view.
	* @param nested - whether the call is a transport sub-dispatch, not a model-direct call.
	* @returns the definition that may run, or undefined when the call must be rejected.
	*/
	resolveExecution(name, scope, nested) {
		const tool = this.get(name, scope);
		if (tool === void 0) return void 0;
		if (this.collapses(name, scope, nested)) return void 0;
		return tool;
	}
	/**
	* Project visible definitions onto the allowlisted model-facing schema fields,
	* excluding execution and presentation callbacks.
	* @param scope - the viewing scope (the agent); omitted = the global view.
	* @returns one deep-cloned schema per visible tool.
	*/
	schemas(scope) {
		return [...this.view(scope).visible.values()].map((definition) => this.schemaOf(definition, true));
	}
	/** Project visible callable tools onto the generated PTC mode SDK contract. */
	sdkSchemas(scope) {
		return [...this.view(scope).visible.values()].filter((definition) => definition.name !== RUN_CODE_NAME).map((definition) => {
			const output = snapshotJsonValue(definition.output.schema);
			/* v8 ignore next -- registration already validated and retained this schema as lossless JSON. */
			if (output === void 0) throw new Error(`tool "${definition.name}" output schema must be lossless JSON before SDK projection`);
			return {
				...this.schemaOf(definition, true),
				output
			};
		});
	}
	/** Project one definition onto the model-facing schema fields. */
	schemaOf(definition, detachParameters) {
		const { name, description, parameters, deferLoading } = definition;
		const detached = detachParameters ? snapshotJsonValue(parameters) : parameters;
		if (detached === void 0) throw new Error(`tool "${name}" parameters must be lossless JSON before schema projection`);
		return {
			name,
			description,
			parameters: detached,
			...deferLoading === true ? { deferLoading } : {}
		};
	}
	/**
	* Classify a pending call through the caller's visible tool definition. Only
	* an exact `true` is parallel; unknown, hidden, undeclared, invalid, or
	* throwing classifiers are exclusive.
	* @param exec - call name, parsed arguments, and optional agent scope.
	* @returns the fail-closed scheduling mode.
	*/
	executionMode(exec) {
		const tool = this.resolveExecution(exec.name, exec.agent, exec.parent !== void 0);
		if (!tool?.isConcurrencySafe) return { kind: "exclusive" };
		try {
			return tool.isConcurrencySafe(exec.arguments) === true ? { kind: "parallel" } : { kind: "exclusive" };
		} catch {
			return { kind: "exclusive" };
		}
	}
	/**
	* Run the `tools/ptc-dispatch-log` waterfall over one settled sub-dispatch
	* and return the content the bridge should log on `tool/ptc-dispatch`.
	* Contained: when a listener throws, the method logs the original settled
	* content; that failure must not fail the dispatch or omit the settle event. Private:
	* the ONE consumer is the `run_code` bridge this registry constructs, which
	* receives it as a capability parameter (the `requireRuntime` idiom) — the
	* waterfall, not this invoker, is the public extension point.
	*/
	async shapeDispatchLog(dispatch) {
		try {
			return await this.ctx.waterfall(scopeTarget(this, dispatch.agent), "tools/ptc-dispatch-log", dispatch, () => Promise.resolve(dispatch.content));
		} catch (error) {
			this.ctx.logger.warn(`tools: ptc-dispatch-log listener failed for ${dispatch.name}: ${errorMessage(error)}; logging the original settled content`);
			return dispatch.content;
		}
	}
	/**
	* Whether the `ptc` mode collapse denies a model-direct call: only the
	* reserved `run_code` transport may be named. Nested sub-dispatches (a
	* `parent` token set) bypass the collapse. One home for the
	* security-relevant predicate, shared by {@link resolveExecution} and
	* {@link createExecution} so the two can never drift apart.
	*
	* Resolved through {@link modeFor}, NOT `defaultMode`: an agent given `ptc`
	* by an agent preset under a native deployment is the composition
	* `dsh-agent-tool-presentation` exists for, and reading the deployment default would
	* leave exactly that agent uncollapsed — announcing one surface while
	* executing another, which is the bypass this collapse closes.
	* @param name - the tool name as registered.
	* @param scope - the viewing scope whose effective presentation mode applies.
	* @param nested - whether the call is a transport sub-dispatch, not a model-direct call.
	*/
	collapses(name, scope, nested) {
		return !nested && this.modeFor(scope) === "ptc" && name !== "run_code";
	}
	/**
	* Execute through pre-policy, guards, around-dispatch, post-policy,
	* definition-owned content finalization, and final notification. Tool and
	* listener failures resolve as materialized error results; an invisible tool
	* reports `UNKNOWN_TOOL`. The returned outcome is the same lossless, frozen
	* snapshot final observers receive. Cancellation
	* arriving after entry and before final result materialization skips a
	* not-yet-started body with `ABORTED_BEFORE_DISPATCH` or replaces a
	* successful started outcome with `ABORTED`; already-started work is still
	* drained and may retain a tool-owned structured error.
	* @param exec - the typed same-process call input. The registry assigns its
	*   correlation token before policy begins.
	* @returns the materialized final result.
	*/
	async execute(exec) {
		return this.prepareExecution(exec, (prepared) => this.completeScheduledExecution(prepared));
	}
	async completeScheduledExecution(prepared) {
		switch (prepared.kind) {
			case "dispatch": {
				const dispatched = await this.dispatchScheduledExecution(prepared.exec);
				return dispatched.kind === "post-result" ? await this.finalizeScheduledExecution(prepared.exec, dispatched.result) : this.finishScheduledExecution(prepared.exec, dispatched.result);
			}
			case "post-result": return await this.finalizeScheduledExecution(prepared.exec, prepared.result);
			case "final-result": return this.finishScheduledExecution(prepared.exec, prepared.result);
			/* v8 ignore next -- closed-union exhaustiveness guard */
			default: return assertNever(prepared, "scheduled tool preparation");
		}
	}
	createExecution(exec) {
		const deferredContexts = [];
		const token = createExecutionToken();
		const callId = exec.callId;
		const rootCallId = exec.rootCallId ?? callId;
		const name = exec.name;
		const agent = exec.agent;
		const parent = exec.parent;
		const signal = exec.signal;
		const visible = this.get(name, agent);
		const collapsed = visible !== void 0 && this.collapses(name, agent, parent !== void 0);
		const concludingExecutions = this.concludingExecutions;
		const base = {
			token,
			callId,
			rootCallId,
			name,
			signal,
			...agent !== void 0 ? { agent } : {},
			...parent !== void 0 ? { parent } : {},
			...exec.schema !== void 0 ? { schema: exec.schema } : {},
			deferContext(context) {
				deferredContexts.push(context);
			},
			concludeTurn() {
				concludingExecutions.add(this);
			}
		};
		const capturedFinalizer = visible?.finalizeContent?.bind(visible);
		const capturedProjector = visible?.projectContent?.bind(visible);
		const finalizerFor = () => collapsed && !signal.aborted ? void 0 : capturedFinalizer;
		try {
			const detached = snapshotJsonValue(exec.arguments);
			if (detached === void 0) throw new TypeError("tool execution arguments must be losslessly JSON-serializable");
			const execution = {
				...base,
				arguments: deepFreeze(detached)
			};
			this.deferredContexts.set(execution, deferredContexts);
			this.contentFinalizers.set(execution, finalizerFor());
			if (!collapsed) this.contentProjectors.set(execution, capturedProjector);
			this.cancellationStates.set(execution, {
				callerSignal: signal,
				bodyInvoked: false
			});
			if (collapsed) {
				if (signal.aborted) return {
					kind: "final-result",
					exec: execution,
					result: toolAbortedBeforeDispatchResult()
				};
				return {
					kind: "final-result",
					exec: execution,
					result: toolErrorResult(new ToolNotFoundError(name, `only \`${RUN_CODE_NAME}\` is callable directly — call \`${name}\` from inside a \`${RUN_CODE_NAME}\` program instead`))
				};
			}
			return {
				kind: "ready",
				exec: execution
			};
		} catch (error) {
			const execution = {
				...base,
				arguments: void 0
			};
			this.contentFinalizers.set(execution, finalizerFor());
			return {
				kind: "final-result",
				exec: execution,
				result: toolErrorResult(error)
			};
		}
	}
	/**
	* Run the ordered pre-execute and monotonic guard stages for the scheduler.
	* @param input - the caller-supplied execution input.
	* @returns the prepared execution plus the next scheduler stage.
	* @internal
	*/
	async prepareScheduledExecution(input) {
		return this.prepareExecution(input, (prepared) => prepared);
	}
	async prepareExecution(input, next) {
		const created = this.createExecution(input);
		if (created.kind !== "ready") return next(created);
		const exec = created.exec;
		if (this.callerCancelled(exec)) return next({
			kind: "final-result",
			exec,
			result: toolAbortedBeforeDispatchResult()
		});
		try {
			const carrier = scopeTarget(this, exec.agent);
			const gate = await this.ctx.waterfall(carrier, "tools/pre-execute", exec, () => Promise.resolve({ kind: "allow" }));
			const askResolution = gate.kind === "ask" ? await this.serviceAsk(exec, gate) : {
				decision: gate,
				approvalCancelled: false
			};
			const { decision } = askResolution;
			if (this.callerCancelled(exec) && askResolution.approvalCancelled) return await next({
				kind: "post-result",
				exec,
				result: toolAbortedBeforeDispatchResult()
			});
			if (decision.kind === "cancel") return await next({
				kind: "post-result",
				exec,
				result: toolAbortedBeforeDispatchResult()
			});
			const denialReason = decision.kind === "allow" ? this.guardReason(exec) : decision.reason;
			const denialInfo = decision.kind === "deny" ? decision.info : void 0;
			if (denialReason !== void 0) return await next({
				kind: "post-result",
				exec,
				result: this.materializeFinalResult({
					content: [{
						type: "text",
						text: `Error: ${denialReason}`
					}],
					isError: true,
					error: {
						message: denialReason,
						...denialInfo === void 0 ? {} : { info: denialInfo }
					}
				})
			});
			if (this.callerCancelled(exec)) return await next({
				kind: "post-result",
				exec,
				result: toolAbortedBeforeDispatchResult()
			});
			return await next({
				kind: "dispatch",
				exec
			});
		} catch (error) {
			return next({
				kind: "final-result",
				exec,
				result: toolErrorResult(error)
			});
		}
	}
	/** Whether the original caller signal is currently aborted. */
	callerCancelled(exec) {
		const state = this.cancellationStates.get(exec);
		/* v8 ignore next -- only registry-minted executions reach the staged scheduler methods */
		if (state === void 0) throw new Error("tool registry scheduler invariant violated: missing cancellation state");
		return state.callerSignal.aborted;
	}
	/** Canonical cancellation outcome selected by whether the tool body started. */
	cancellationResult(exec, prior) {
		const state = this.cancellationStates.get(exec);
		/* v8 ignore next -- only registry-minted executions reach the staged scheduler methods */
		if (state === void 0) throw new Error("tool registry scheduler invariant violated: missing cancellation state");
		return state.bodyInvoked ? toolAbortedResult(prior) : toolAbortedBeforeDispatchResult(prior);
	}
	/**
	* Dispatch the registered body with the original caller signal fused back
	* into any around-wrapper replacement. Cancellation never abandons the body:
	* a started promise reaches quiescence before its outcome becomes `ABORTED`.
	*/
	async dispatchToolBody(exec) {
		const state = this.cancellationStates.get(exec);
		/* v8 ignore next -- only registry-minted executions reach the staged scheduler methods */
		if (state === void 0) throw new Error("tool registry scheduler invariant violated: missing cancellation state");
		const wrapperSignal = exec.signal;
		const fused = fuseToolSignals(state.callerSignal, wrapperSignal);
		const signal = fused.signal;
		if (isAborted(signal)) {
			fused.dispose();
			return toolAbortedBeforeDispatchResult();
		}
		exec.signal = signal;
		try {
			const tool = this.resolveExecution(exec.name, exec.agent, exec.parent !== void 0);
			if (!tool) throw new ToolNotFoundError(exec.name);
			state.bodyInvoked = true;
			const returned = await tool.execute(exec.arguments, exec);
			const result = this.createSuccessResult(exec, tool, returned);
			return isAborted(signal) ? toolAbortedResult(result) : result;
		} catch (error) {
			return toolErrorResult(error);
		} finally {
			fused.dispose();
			exec.signal = wrapperSignal;
		}
	}
	/**
	* Run around-dispatch and the tool body. Tool and unknown-tool failures still
	* receive post-execute; pipeline failures are already final.
	* @param exec - the prepared execution.
	* @returns whether the result still needs post-execute.
	* @internal
	*/
	async dispatchScheduledExecution(exec) {
		try {
			const mutableExec = exec;
			const carrier = scopeTarget(this, exec.agent);
			const result = await this.ctx.waterfall(carrier, "tools/execute", mutableExec, () => this.dispatchToolBody(mutableExec));
			const normalized = this.normalizeDispatchResult(exec, result);
			const deferredContexts = this.deferredContexts.get(exec);
			/* v8 ignore next -- dispatch only receives executions minted by this registry's prepare stage */
			if (deferredContexts === void 0) throw new Error("tool registry scheduler invariant violated: unprepared execution");
			const resultWithDeferredContexts = deferredContexts.length === 0 ? normalized : this.markCanonical(exec, {
				...normalized,
				additionalContexts: [...deferredContexts, ...normalized.additionalContexts ?? []]
			});
			return {
				kind: "post-result",
				result: this.callerCancelled(exec) && !resultWithDeferredContexts.isError ? this.cancellationResult(exec, resultWithDeferredContexts) : resultWithDeferredContexts
			};
		} catch (error) {
			return {
				kind: "final-result",
				result: toolErrorResult(error)
			};
		}
	}
	/**
	* Run ordered post-execute, then apply definition-owned content finalization,
	* materialize, and notify the final outcome.
	* @param exec - the prepared execution.
	* @param result - dispatch/pre result that still needs post-execute.
	* @returns the materialized final result.
	* @internal
	*/
	async finalizeScheduledExecution(exec, result) {
		try {
			const project = this.contentProjectors.get(exec);
			this.contentProjectors.delete(exec);
			const content = project?.(exec, result);
			const projected = content === void 0 ? result : this.markCanonical(exec, this.materializeFinalResult({
				...result,
				content
			}));
			const postResult = await this.postExecute(exec, projected);
			return this.finishScheduledExecution(exec, this.callerCancelled(exec) && !postResult.isError ? this.cancellationResult(exec, postResult) : postResult);
		} catch (error) {
			return this.finishScheduledExecution(exec, toolErrorResult(error));
		}
	}
	/**
	* Materialize the candidate, apply definition-owned content finalization,
	* then materialize and notify the authoritative result.
	* @param exec - the prepared execution.
	* @param result - final result.
	* @returns the materialized final result.
	* @internal
	*/
	finishScheduledExecution(exec, result) {
		let materializedResult;
		try {
			materializedResult = this.materializeFinalResult(result);
		} catch (error) {
			materializedResult = this.materializeFinalResult(toolErrorResult(error));
		}
		let finalResult;
		try {
			finalResult = this.materializeFinalResult(this.applyFinalContent(exec, materializedResult));
		} catch (error) {
			finalResult = this.materializeFinalResult(toolErrorResult(error));
		}
		this.notifyResult(exec, finalResult);
		return finalResult;
	}
	/** Apply the snapshotted tool-owned content transform without exposing other result fields. */
	applyFinalContent(exec, result) {
		const finalizeContent = this.contentFinalizers.get(exec);
		if (finalizeContent === void 0) return result;
		const content = finalizeContent(exec, result);
		return content === void 0 ? result : {
			...result,
			content
		};
	}
	/** Notify observers without exposing a mutation or error channel into the outcome. */
	notifyResult(exec, result) {
		Object.freeze(exec);
		const { name: toolName, callId } = exec;
		const reportFailure = (error) => {
			this.ctx.logger.warn(`tool "${toolName}" (${callId}): tools/result observer failed: ${errorMessage(error)}`);
		};
		const callbacks = this.ctx.events.dispatch("emit", [
			scopeTarget(this, exec.agent),
			"tools/result",
			exec,
			result
		]);
		for (const callback of callbacks) try {
			const returned = callback(exec, result);
			Promise.resolve(returned).catch(reportFailure);
		} catch (error) {
			reportFailure(error);
		}
	}
	/**
	* Resolve an `ask` decision to allow/deny through the approval seam. The
	* seam is consumed opportunistically with `ctx.get('approval')` — a
	* deployment that composes no ApprovalService keeps the historical degrade
	* to deny, and an unmount mid-session degrades the same way on the next ask.
	* An agent-less execution also degrades: without an agent there is no
	* session to audit to and no UI to route to. Otherwise the outcome maps
	* one-to-one — `allowed-once` proceeds; the three non-grants deny with
	* distinct reasons so the model can tell a human "no" from an absent
	* approval channel.
	*/
	async serviceAsk(exec, ask) {
		const approval = this.ctx.get("approval");
		if (approval === void 0) return {
			decision: {
				kind: "deny",
				reason: ask.reason ?? `tool "${exec.name}" requires approval (not yet supported)`
			},
			approvalCancelled: false
		};
		if (exec.agent === void 0) return {
			decision: {
				kind: "deny",
				reason: `tool "${exec.name}" requires approval, but the call has no agent to route it through`
			},
			approvalCancelled: false
		};
		const outcome = await approval.request({
			agent: exec.agent,
			toolName: exec.name,
			callId: exec.callId,
			...ask.reason !== void 0 ? { reason: ask.reason } : {},
			...ask.displayReason !== void 0 ? { displayReason: ask.displayReason } : {},
			signal: exec.signal
		});
		switch (outcome) {
			case "allowed-once": return {
				decision: { kind: "allow" },
				approvalCancelled: false
			};
			case "rejected": return {
				decision: {
					kind: "deny",
					reason: `the user rejected tool "${exec.name}"`
				},
				approvalCancelled: false
			};
			case "cancelled": return {
				decision: {
					kind: "deny",
					reason: `approval for tool "${exec.name}" was cancelled`
				},
				approvalCancelled: true
			};
			case "unavailable": return {
				decision: {
					kind: "deny",
					reason: `tool "${exec.name}" requires approval, but no approval channel is available`
				},
				approvalCancelled: false
			};
			default: return assertNever(outcome, "ApprovalOutcome");
		}
	}
	/**
	* Run the `tools/post-execute` waterfall over a dispatched `result` and apply
	* its {@link PostToolDecision}: `accept` keeps the call successful (replacing
	* `content` when given), `block` turns it into an `isError` whose content is
	* the corrective `feedback`. Either decision may attach `additionalContexts`,
	* which are ferried on the returned result for the loop's active-batch FIFO.
	* Context deferred by the tool body survives an accepted result but is
	* discarded when the outer call is blocked; a block exposes only context the
	* blocking decision explicitly supplied.
	* Runs inside `execute`'s outer try/catch (a throwing listener → isError).
	*/
	async postExecute(exec, result) {
		const decision = await this.ctx.waterfall(scopeTarget(this, exec.agent), "tools/post-execute", exec, result, () => Promise.resolve({ kind: "accept" }));
		const decisionContexts = decision.additionalContexts ?? [];
		if (decision.kind === "block") {
			const message = failureMessageFromContent(decision.feedback);
			return this.markCanonical(exec, {
				content: decision.feedback,
				isError: true,
				error: { message },
				...decisionContexts.length > 0 ? { additionalContexts: decisionContexts } : {}
			});
		}
		if (Object.hasOwn(decision, "content") && Object.hasOwn(decision, "value")) throw new TypeError("tools/post-execute accept decision cannot replace both value and content");
		const additionalContexts = [...result.additionalContexts ?? [], ...decisionContexts];
		if (Object.hasOwn(decision, "value")) {
			if (result.isError) throw new TypeError("tools/post-execute cannot replace the value of a failed result");
			const tool = this.resolveExecution(exec.name, exec.agent, exec.parent !== void 0);
			if (tool === void 0) throw new ToolNotFoundError(exec.name);
			const replaced = this.createSuccessResult(exec, tool, decision.value);
			return this.markCanonical(exec, {
				...replaced,
				...additionalContexts.length > 0 ? { additionalContexts } : {}
			});
		}
		return this.markCanonical(exec, {
			...result,
			...decision.content !== void 0 ? { content: decision.content } : {},
			...additionalContexts.length > 0 ? { additionalContexts } : {}
		});
	}
	/** Registry-normalized results and the exact dispatch that validated each value. */
	canonicalResults = /* @__PURE__ */ new WeakMap();
	/** Mark one registry-normalized result as canonical only for its owning dispatch. */
	markCanonical(exec, result) {
		this.canonicalResults.set(result, exec.token);
		return result;
	}
	/** Snapshot, validate, render, and optionally project one successful body value. */
	createSuccessResult(exec, tool, candidate) {
		const detached = snapshotToolValue(tool.name, candidate);
		const violations = validateJsonSchemaValue(tool.output.schema, detached, "value");
		if (violations.length > 0) throw new ToolOutputError(tool.name, violations);
		const value = deepFreeze(detached);
		let rendered;
		try {
			rendered = tool.output.render(exec.arguments, value);
		} catch (error) {
			throw projectionError(tool.name, "render", error);
		}
		const content = snapshotProjection(tool.name, "render", rendered);
		let meta;
		if (exec.parent === void 0 && tool.output.presentationMeta !== void 0) {
			let projected;
			try {
				projected = tool.output.presentationMeta(exec.arguments, value);
			} catch (error) {
				throw projectionError(tool.name, "presentationMeta", error);
			}
			meta = snapshotProjection(tool.name, "presentationMeta", projected);
		}
		const concludesTurn = this.concludingExecutions.has(exec);
		return this.markCanonical(exec, this.materializeFinalResult({
			isError: false,
			value,
			content,
			...meta !== void 0 ? { meta } : {},
			...concludesTurn ? { concludesTurn: true } : {}
		}));
	}
	/** Normalize an around-dispatch wrapper's authored result through the owning output contract. */
	normalizeDispatchResult(exec, result) {
		if (this.canonicalResults.get(result) === exec.token) return result;
		if (result.isError) return this.markCanonical(exec, {
			isError: true,
			error: result.error,
			content: result.content,
			...result.meta !== void 0 ? { meta: result.meta } : {},
			...result.additionalContexts !== void 0 ? { additionalContexts: result.additionalContexts } : {}
		});
		const tool = this.resolveExecution(exec.name, exec.agent, exec.parent !== void 0);
		if (tool === void 0) throw new ToolNotFoundError(exec.name);
		const normalized = this.createSuccessResult(exec, tool, result.value);
		return this.markCanonical(exec, {
			...normalized,
			...result.additionalContexts !== void 0 ? { additionalContexts: result.additionalContexts } : {}
		});
	}
	/** Materialize the authoritative commit outcome once, immediately before `tools/result`. */
	materializeFinalResult(result) {
		const presentation = {
			content: result.content,
			...result.meta !== void 0 ? { meta: result.meta } : {},
			...result.additionalContexts !== void 0 ? { additionalContexts: result.additionalContexts } : {}
		};
		if (result.isError) return materializePresentation({
			isError: true,
			error: result.error,
			...presentation
		});
		return deepFreeze({
			...materializePresentation({
				isError: false,
				...presentation,
				...result.concludesTurn === true ? { concludesTurn: true } : {}
			}),
			value: result.value
		});
	}
};
/** Mint a same-process correlation token whose identity is its value. */
function createExecutionToken() {
	return Symbol("dsh.tool.execution");
}
function toolErrorResult(error) {
	const info = errorInfo(error);
	const message = errorMessage(error);
	return {
		content: [{
			type: "text",
			text: `Error: ${message}`
		}],
		isError: true,
		error: {
			message,
			...info ? { info } : {}
		}
	};
}
/** Read live abort state across an await without treating it as synchronously immutable. */
function isAborted(signal) {
	return signal.aborted;
}
/**
* Fuse caller and wrapper cancellation without nesting `AbortSignal.any`.
* Keeping the relay dispatch-scoped also removes listeners when work settles.
*/
function fuseToolSignals(caller, wrapper) {
	if (caller === wrapper) return {
		signal: caller,
		dispose() {}
	};
	const controller = new AbortController();
	let listening = false;
	const dispose = () => {
		if (!listening) return;
		listening = false;
		caller.removeEventListener("abort", abortFromCaller);
		wrapper.removeEventListener("abort", abortFromWrapper);
	};
	const abortFrom = (source) => {
		const reason = source.reason;
		controller.abort(reason);
		dispose();
	};
	const abortFromCaller = () => {
		abortFrom(caller);
	};
	const abortFromWrapper = () => {
		abortFrom(wrapper);
	};
	if (wrapper.aborted) abortFromWrapper();
	else if (caller.aborted) abortFromCaller();
	else {
		listening = true;
		caller.addEventListener("abort", abortFromCaller, { once: true });
		wrapper.addEventListener("abort", abortFromWrapper, { once: true });
	}
	return {
		signal: controller.signal,
		dispose
	};
}
/** Canonical result when cancellation supersedes success after body invocation. */
function toolAbortedResult(prior) {
	const additionalContexts = prior?.additionalContexts ?? [];
	return {
		content: [{
			type: "text",
			text: "Error: tool call aborted"
		}],
		isError: true,
		error: {
			message: "tool call aborted",
			info: {
				name: "AbortError",
				code: TOOL_ABORTED
			}
		},
		...additionalContexts.length > 0 ? { additionalContexts } : {}
	};
}
/** Canonical result when cancellation prevents tool body invocation. */
function toolAbortedBeforeDispatchResult(prior) {
	const additionalContexts = prior?.additionalContexts ?? [];
	return {
		content: [{
			type: "text",
			text: "Error: tool call aborted before dispatch"
		}],
		isError: true,
		error: {
			message: "tool call aborted before dispatch",
			info: {
				name: "AbortError",
				code: TOOL_ABORTED_BEFORE_DISPATCH
			}
		},
		...additionalContexts.length > 0 ? { additionalContexts } : {}
	};
}
//#endregion
//#region lib/types/cdp.js
/**
* Optional, zero-dependency Chromium CDP browser fast-lane.
* When the user's Chrome/Edge exposes a local remote debugging port (e.g. 9222),
* reads interactive DOM elements or page text directly over Node's built-in
* `fetch` + `WebSocket`. Never launches a separate browser and fails quietly
* back to UIA + OCR when no local debug port is open.
*/
const DEFAULT_PORTS = [9222];
const BROWSER_SUFFIX_RE = /\s*(?:[-–—]\s*(?:google\s+chrome|microsoft[\u200b\s]*edge|chromium|brave|vivaldi|opera|mozilla\s+firefox|360极速浏览器|qq浏览器)(?:\s*[-–—]\s*[^-–—]+)?|\(\d+\))$/i;
/** Strip common browser window title suffixes so Chrome/Edge window titles match CDP page titles cleanly. */
function normalizeBrowserTitle(title) {
	let s = title.replace(/\u200b/g, "").trim();
	for (let i = 0; i < 2; i++) {
		const next = s.replace(BROWSER_SUFFIX_RE, "").trim();
		if (next === s) break;
		s = next;
	}
	return s.toLowerCase();
}
/** Verify a CDP WebSocket URL points strictly to the loopback interface on the expected port. */
function isLocalCdpWsUrl(wsUrl, expectedPort) {
	try {
		const u = new URL(wsUrl);
		if (u.protocol !== "ws:") return false;
		const host = u.hostname.toLowerCase();
		if (host !== "127.0.0.1" && host !== "localhost" && host !== "[::1]" && host !== "::1") return false;
		if (expectedPort !== void 0) {
			const port = Number(u.port);
			if (!Number.isInteger(port) || port !== expectedPort) return false;
		}
		return true;
	} catch {
		return false;
	}
}
/**
* Probe candidate localhost debugging ports and return the matching visible page target.
* Never falls back to an unrelated tab (`pages[0]`) when `titleHint` fails to match or multiple
* tabs are ambiguous — callers fall back to UIA / OCR instead of leaking another tab's DOM.
*/
async function findCdpTarget(options = {}) {
	const ports = options.ports && options.ports.length > 0 ? options.ports : DEFAULT_PORTS;
	const timeoutMs = options.timeoutMs ?? 280;
	const hint = options.titleHint ? normalizeBrowserTitle(options.titleHint) : "";
	const urlHint = options.urlHint?.trim().toLowerCase() ?? "";
	for (const port of ports) {
		if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
		try {
			const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(timeoutMs) });
			if (!res.ok) continue;
			const list = await res.json();
			if (!Array.isArray(list)) continue;
			const pages = list.filter((t) => t.type === "page" && typeof t.webSocketDebuggerUrl === "string" && isLocalCdpWsUrl(t.webSocketDebuggerUrl, port) && !t.url.startsWith("devtools://") && !t.url.startsWith("chrome-extension://") && !(options.harnessUrl && isHarnessAddress(t.url, options.harnessUrl)));
			if (pages.length === 0) continue;
			if (urlHint) {
				const byUrl = pages.find((p) => p.url.toLowerCase().includes(urlHint));
				if (byUrl) return {
					port,
					target: byUrl
				};
			}
			if (hint) {
				const exact = pages.filter((p) => normalizeBrowserTitle(p.title) === hint);
				if (exact.length === 1) return {
					port,
					target: exact[0]
				};
				if (exact.length > 1) continue;
				const contains = pages.filter((p) => {
					const t = normalizeBrowserTitle(p.title);
					return t.length >= 2 && (t.includes(hint) || hint.includes(t));
				});
				if (contains.length === 1) return {
					port,
					target: contains[0]
				};
				continue;
			}
			if (pages.length === 1) return {
				port,
				target: pages[0]
			};
		} catch {}
	}
}
/** Execute one CDP `Runtime.evaluate` returning JSON on a validated local debugger WebSocket URL. */
async function evalCdpJson(wsUrl, expression, timeoutMs = 2500, expectedPort) {
	if (!isLocalCdpWsUrl(wsUrl, expectedPort)) return void 0;
	const WS = globalThis.WebSocket;
	if (typeof WS !== "function") return void 0;
	return new Promise((resolve) => {
		let settled = false;
		const finish = (value) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			try {
				ws.close();
			} catch {}
			resolve(value);
		};
		const ws = new WS(wsUrl);
		const timer = setTimeout(() => finish(void 0), timeoutMs);
		ws.addEventListener("open", () => {
			ws.send(JSON.stringify({
				id: 1,
				method: "Runtime.evaluate",
				params: {
					expression,
					returnByValue: true,
					awaitPromise: false
				}
			}));
		});
		ws.addEventListener("message", (event) => {
			try {
				const msg = JSON.parse(String(event.data));
				if (msg.id === 1) finish(msg.result?.result?.value);
			} catch {
				finish(void 0);
			}
		});
		ws.addEventListener("error", () => finish(void 0));
		ws.addEventListener("close", () => finish(void 0));
	});
}
const COLLECT_DOM_SCRIPT = `(() => {
  const sel = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="textbox"],[contenteditable="true"]';
  const nodes = Array.from(document.querySelectorAll(sel));
  const out = [];
  const vw = window.innerWidth, vh = window.innerHeight;
  for (const el of nodes) {
    if (out.length >= 120) break;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const isPwd = tag === 'input' && type === 'password';
    const role = el.getAttribute('role') || (tag === 'a' ? 'Link' : tag === 'button' ? 'Button' : (tag === 'input' || tag === 'textarea' || el.isContentEditable) ? 'Edit' : tag);
    const name = (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.innerText || el.getAttribute('title') || el.getAttribute('name') || '').trim().replace(/\\s+/g, ' ').slice(0, 100);
    const val = isPwd ? '[password]' : (typeof el.value === 'string' && el.value ? el.value.slice(0, 80) : undefined);
    const css = el.id ? '#' + CSS.escape(el.id) : tag + (el.getAttribute('name') ? '[name="' + el.getAttribute('name').replace(/"/g, '') + '"]' : '');
    out.push({
      role, name, selector: css,
      x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height),
      ...(val !== undefined ? { value: val } : {}),
      ...(tag === 'input' || tag === 'textarea' || el.isContentEditable ? { editable: true } : {}),
      ...(isPwd ? { password: true } : {}),
    });
  }
  return out;
})()`;
/** Read visible interactive DOM controls from a local CDP-enabled browser tab. */
async function readCdpElements(options = {}) {
	const found = await findCdpTarget(options);
	if (!found?.target.webSocketDebuggerUrl) return void 0;
	const elements = await evalCdpJson(found.target.webSocketDebuggerUrl, COLLECT_DOM_SCRIPT, 2500, found.port);
	if (!Array.isArray(elements)) return void 0;
	return {
		port: found.port,
		title: found.target.title,
		url: found.target.url,
		elements
	};
}
/** Read visible innerText from a local CDP-enabled browser tab (excluding password inputs). */
async function readCdpText(options = {}) {
	const found = await findCdpTarget(options);
	if (!found?.target.webSocketDebuggerUrl) return void 0;
	const text = await evalCdpJson(found.target.webSocketDebuggerUrl, "String(document.body && document.body.innerText ? document.body.innerText : \"\")", 2500, found.port);
	if (typeof text !== "string" || text.trim() === "") return void 0;
	const maxTail = options.tail ?? 4e3;
	return {
		port: found.port,
		title: found.target.title,
		url: found.target.url,
		text: text.length > maxTail ? text.slice(-maxTail) : text
	};
}
//#endregion
//#region lib/types/browser/page.js
/**
* What runs inside a page, in an isolated world of the plugin's own (the
* page's scripts cannot see it): numbering the controls the agent can use,
* finding one again by its number, and reading the text. Plus the key table
* for Input.dispatchKeyEvent.
*/
/** The isolated world keeps number -> element (weakly) and element -> number across calls until the page navigates. */
const SETUP = `
var S = globalThis.__dsh || (globalThis.__dsh = { next: 1, ids: new WeakMap(), els: new Map() });
function idOf(el) { var id = S.ids.get(el); if (!id) { id = S.next++; S.ids.set(el, id); S.els.set(id, new WeakRef(el)); } return id; }
function byId(id) { var ref = S.els.get(id); var el = ref && ref.deref(); return el && el.isConnected ? el : null; }
function clean(s) { return String(s || '').replace(/\\s+/g, ' ').trim(); }
function nameOf(el) {
  var label = el.getAttribute('aria-label');
  if (label) return clean(label).slice(0, 80);
  var by = el.getAttribute('aria-labelledby');
  if (by) { var t = by.split(/\\s+/).map(function (i) { var n = document.getElementById(i); return n ? n.innerText : ''; }).join(' '); if (clean(t)) return clean(t).slice(0, 80); }
  if (el.labels && el.labels.length) { var l = clean(el.labels[0].innerText); if (l) return l.slice(0, 80); }
  var tag = el.tagName;
  if (tag === 'INPUT' && (el.type === 'submit' || el.type === 'button' || el.type === 'reset') && el.value) return clean(el.value).slice(0, 80);
  var text = clean(el.innerText || el.textContent);
  if (text && tag !== 'SELECT' && tag !== 'TEXTAREA') return text.slice(0, 80);
  return clean(el.placeholder || el.title || el.alt || (el.querySelector && el.querySelector('img[alt]') ? el.querySelector('img[alt]').alt : '') || el.name || '').slice(0, 80);
}
function roleOf(el) {
  var r = el.getAttribute('role'); if (r) return r;
  var tag = el.tagName;
  if (tag === 'A') return 'link';
  if (tag === 'BUTTON' || tag === 'SUMMARY') return 'button';
  if (tag === 'SELECT') return 'combobox';
  if (tag === 'TEXTAREA') return 'textbox';
  if (tag === 'INPUT') {
    var t = (el.type || 'text').toLowerCase();
    if (t === 'checkbox' || t === 'radio') return t;
    if (t === 'submit' || t === 'button' || t === 'reset' || t === 'image') return 'button';
    if (t === 'range') return 'slider';
    return t === 'search' ? 'searchbox' : 'textbox';
  }
  if (el.isContentEditable) return 'textbox';
  return 'clickable';
}
`;
const CONTROLS = "a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=option],[role=switch],[role=combobox],[role=textbox],[role=searchbox],[role=treeitem],[contenteditable=\"\"],[contenteditable=true],[onclick]";
/** Number the visible controls (all of the page with `all`). */
function snapshotScript(all, max) {
	return `(() => {${SETUP}
  var vw = innerWidth, vh = innerHeight, out = [], truncated = false, seen = new Set();
  var list = document.querySelectorAll(${JSON.stringify(CONTROLS)});
  for (var i = 0; i < list.length; i++) {
    var el = list[i];
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    var st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) continue;
    var inView = r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
    if (!inView && !${all}) continue;
    if (out.length >= ${max}) { truncated = true; break; }
    seen.add(el);
    var item = { id: idOf(el), role: roleOf(el), name: nameOf(el), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    if (!inView) item.offscreen = true;
    var tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (el.type === 'password') { item.password = true; item.value = el.value ? '[password]' : ''; }
      else if (el.type === 'checkbox' || el.type === 'radio') item.checked = !!el.checked;
      else if (tag === 'SELECT') item.value = clean(el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : '').slice(0, 80);
      else item.value = String(el.value || '').slice(0, 120);
    } else if (el.getAttribute('aria-checked')) item.checked = el.getAttribute('aria-checked') === 'true';
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') item.disabled = true;
    out.push(item);
  }
  if (!truncated) {
    var extra = document.querySelectorAll('li,span,div,th,td,label,p');
    for (var j = 0; j < extra.length; j++) {
      var cand = extra[j];
      if (seen.has(cand)) continue;
      var cr = cand.getBoundingClientRect();
      if (cr.width < 12 || cr.height < 12 || cr.width > 400 || cr.height > 80) continue;
      var cinView = cr.bottom > 0 && cr.right > 0 && cr.top < vh && cr.left < vw;
      if (!cinView && !${all}) continue;
      var cst = getComputedStyle(cand);
      if (cst.cursor !== 'pointer' || cst.visibility === 'hidden' || cst.display === 'none' || Number(cst.opacity) === 0) continue;
      if (cand.closest(${JSON.stringify(CONTROLS)}) || cand.querySelector(${JSON.stringify(CONTROLS)})) continue;
      var parent = cand.parentElement;
      if (parent && getComputedStyle(parent).cursor === 'pointer' && clean(parent.innerText || parent.textContent) === clean(cand.innerText || cand.textContent)) continue;
      var cname = nameOf(cand);
      if (!cname || cname.length > 40) continue;
      if (out.length >= ${max}) { truncated = true; break; }
      seen.add(cand);
      var citem = { id: idOf(cand), role: 'clickable', name: cname, x: Math.round(cr.x), y: Math.round(cr.y), w: Math.round(cr.width), h: Math.round(cr.height) };
      if (!cinView) citem.offscreen = true;
      out.push(citem);
    }
  }
  return { title: document.title, url: location.href, vw: vw, vh: vh, scrollY: Math.round(scrollY), scrollH: Math.round(document.documentElement.scrollHeight), items: out, truncated: truncated };
})()`;
}
/** Scroll control `id` into view and report where to click it, and whether something else covers that spot. */
function aimScript(id) {
	return `(() => {${SETUP}
  var el = byId(${id});
  if (!el) return { missing: true };
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  var r = el.getBoundingClientRect();
  var x = r.x + r.width / 2, y = r.y + r.height / 2;
  var hit = document.elementFromPoint(x, y);
  var covered = !!hit && hit !== el && !el.contains(hit) && !hit.contains(el);
  return { x: x, y: y, covered: covered, cover: covered ? (roleOf(hit) + ' "' + nameOf(hit) + '"') : '', role: roleOf(el), name: nameOf(el),
    password: el.type === 'password', disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true', tag: el.tagName,
    editable: el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|email|url|tel|password|number|date|datetime-local|month|week|time)?$/i.test(el.type || '')) || /^(textbox|searchbox|combobox)$/.test(el.getAttribute('role') || '') && el.tagName !== 'SELECT' };
})()`;
}
/** Scroll the page (or the scrollable box around control `id`) by dx, dy CSS pixels; returns where it ended up. */
function scrollScript(id, dx, dy) {
	return `(() => {${SETUP}
  var el = ${id === void 0 ? "null" : `byId(${id})`};
  var box = null;
  for (var n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    var st = getComputedStyle(n);
    if ((${dy} !== 0 && /(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight) || (${dx} !== 0 && /(auto|scroll)/.test(st.overflowX) && n.scrollWidth > n.clientWidth)) { box = n; break; }
  }
  var target = box || document.scrollingElement || document.documentElement;
  var before = target.scrollTop, beforeX = target.scrollLeft;
  target.scrollBy({ left: ${dx}, top: ${dy}, behavior: 'instant' });
  return { box: !!box, moved: target.scrollTop !== before || target.scrollLeft !== beforeX, top: Math.round(target.scrollTop), max: Math.round(target.scrollHeight - target.clientHeight) };
})()`;
}
/** Give control `id` the keyboard focus; with `select`, select its text so typing replaces it. */
function focusScript(id, select) {
	return `(() => {${SETUP}
  var el = byId(${id});
  if (!el) return { missing: true };
  el.focus();
  if (${select}) {
    if (typeof el.select === 'function') el.select();
    else if (el.isContentEditable) { var range = document.createRange(); range.selectNodeContents(el); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(range); }
  }
  var a = document.activeElement;
  return { focused: a === el || el.contains(a), password: el.type === 'password' };
})()`;
}
/** Choose an option of a <select> by its text or value. */
function selectScript(id, option) {
	return `(() => {${SETUP}
  var el = byId(${id});
  if (!el || el.tagName !== 'SELECT') return { missing: !el, notSelect: !!el };
  var want = ${JSON.stringify(option)}.trim().toLowerCase();
  var opts = Array.prototype.slice.call(el.options);
  var o = opts.find(function (x) { return clean(x.text).toLowerCase() === want || String(x.value).toLowerCase() === want; })
    || opts.find(function (x) { return clean(x.text).toLowerCase().indexOf(want) >= 0; });
  if (!o) return { options: opts.map(function (x) { return clean(x.text); }).slice(0, 30) };
  el.value = o.value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return { chosen: clean(o.text) };
})()`;
}
/** The page's visible text. */
function textScript() {
	return `(() => ({ title: document.title, url: location.href, text: String(document.body ? document.body.innerText : '') }))()`;
}
/**
* The page text plus what moved since the wait started watching: DOM changes
* (a counter, so a reply that rewrites the same text still counts) and when
* someone last typed, clicked or scrolled in the page. Only a wait runs this,
* and the agent sends no input while it waits, so that input is the user's.
* The watcher lives in the isolated world and is set up again after a reload.
*/
function waitProbeScript() {
	return `(() => {
    var w = window.__dshWait;
    if (!w) {
      w = window.__dshWait = { muts: 0, input: 0 };
      try { new MutationObserver(function (r) { w.muts += r.length; }).observe(document, { subtree: true, childList: true, characterData: true }); } catch (e) {}
      ['keydown', 'pointerdown', 'wheel', 'input', 'compositionupdate'].forEach(function (t) { addEventListener(t, function () { w.input = Date.now(); }, true); });
    }
    return { title: document.title, url: location.href, text: String(document.body ? document.body.innerText : ''), muts: w.muts, input: w.input, now: Date.now() };
  })()`;
}
/** Whether the field that has the keyboard is a password field. */
function activeIsPasswordScript() {
	return `(() => { var a = document.activeElement; return !!a && a.tagName === 'INPUT' && a.type === 'password'; })()`;
}
const NAMED = {
	enter: {
		key: "Enter",
		code: "Enter",
		vk: 13,
		text: "\r"
	},
	return: {
		key: "Enter",
		code: "Enter",
		vk: 13,
		text: "\r"
	},
	tab: {
		key: "Tab",
		code: "Tab",
		vk: 9
	},
	escape: {
		key: "Escape",
		code: "Escape",
		vk: 27
	},
	esc: {
		key: "Escape",
		code: "Escape",
		vk: 27
	},
	backspace: {
		key: "Backspace",
		code: "Backspace",
		vk: 8
	},
	delete: {
		key: "Delete",
		code: "Delete",
		vk: 46
	},
	del: {
		key: "Delete",
		code: "Delete",
		vk: 46
	},
	space: {
		key: " ",
		code: "Space",
		vk: 32,
		text: " "
	},
	up: {
		key: "ArrowUp",
		code: "ArrowUp",
		vk: 38
	},
	down: {
		key: "ArrowDown",
		code: "ArrowDown",
		vk: 40
	},
	left: {
		key: "ArrowLeft",
		code: "ArrowLeft",
		vk: 37
	},
	right: {
		key: "ArrowRight",
		code: "ArrowRight",
		vk: 39
	},
	arrowup: {
		key: "ArrowUp",
		code: "ArrowUp",
		vk: 38
	},
	arrowdown: {
		key: "ArrowDown",
		code: "ArrowDown",
		vk: 40
	},
	arrowleft: {
		key: "ArrowLeft",
		code: "ArrowLeft",
		vk: 37
	},
	arrowright: {
		key: "ArrowRight",
		code: "ArrowRight",
		vk: 39
	},
	home: {
		key: "Home",
		code: "Home",
		vk: 36
	},
	end: {
		key: "End",
		code: "End",
		vk: 35
	},
	pageup: {
		key: "PageUp",
		code: "PageUp",
		vk: 33
	},
	pagedown: {
		key: "PageDown",
		code: "PageDown",
		vk: 34
	},
	page_up: {
		key: "PageUp",
		code: "PageUp",
		vk: 33
	},
	page_down: {
		key: "PageDown",
		code: "PageDown",
		vk: 34
	}
};
for (let i = 1; i <= 12; i++) NAMED[`f${i}`] = {
	key: `F${i}`,
	code: `F${i}`,
	vk: 111 + i
};
const MODIFIERS = {
	alt: 1,
	ctrl: 2,
	control: 2,
	cmd: 4,
	meta: 4,
	win: 4,
	super: 4,
	shift: 8
};
/** "ctrl+a", "Enter", "shift+Tab" ... into key strokes; space separates a sequence ("Tab Tab Enter"). */
function parsePageKeys(text) {
	const strokes = [];
	for (const combo of text.trim().split(/\s+/).filter(Boolean)) {
		const parts = combo.split("+").map((part) => part.trim()).filter(Boolean);
		let modifiers = 0;
		let def;
		for (const [index, raw] of parts.entries()) {
			const lower = raw.toLowerCase();
			if (index < parts.length - 1 && MODIFIERS[lower] !== void 0) {
				modifiers |= MODIFIERS[lower];
				continue;
			}
			if (NAMED[lower]) def = NAMED[lower];
			else if ([...raw].length === 1) {
				const ch = raw;
				const upper = ch.toUpperCase();
				const letter = /[a-z]/i.test(ch);
				const digit = /[0-9]/.test(ch);
				def = {
					key: ch,
					code: letter ? `Key${upper}` : digit ? `Digit${ch}` : "",
					vk: letter || digit ? upper.charCodeAt(0) : 0,
					text: ch
				};
			} else throw new Error(`Unknown key "${raw}".`);
		}
		if (!def) throw new Error(`No key in "${combo}".`);
		strokes.push({
			def,
			modifiers
		});
	}
	if (strokes.length === 0) throw new Error("key needs text, e.g. \"Enter\" or \"ctrl+a\".");
	return strokes;
}
//#endregion
//#region lib/types/browser/lane.js
/**
* Web pages worked in the background: tabs of the agent browser (the
* plugin's own Chrome / Edge) or, with the browser extension, background tabs
* of the user's own browser. Every action goes to the page over the DevTools
* protocol (synthetic mouse and key events, inserted text), so the user's
* screen, pointer and keyboard are never touched.
*/
/** Parse pixel dimensions from a JPEG SOF marker so reported size and click scale always match the actual image. */
function jpegSize(buf) {
	if (buf.length < 4 || buf[0] !== 255 || buf[1] !== 216) return void 0;
	let i = 2;
	while (i + 3 < buf.length) {
		if (buf[i] !== 255) {
			i++;
			continue;
		}
		while (i < buf.length && buf[i] === 255) i++;
		if (i >= buf.length) break;
		const marker = buf[i++];
		if (marker === 217 || marker === 218) break;
		if (marker >= 208 && marker <= 215 || marker === 1) continue;
		if (i + 1 >= buf.length) break;
		const len = buf[i] << 8 | buf[i + 1];
		if (len < 2 || i + len > buf.length) break;
		if (marker >= 192 && marker <= 195 || marker >= 197 && marker <= 199 || marker >= 201 && marker <= 203 || marker >= 205 && marker <= 207) {
			if (len >= 7) return {
				height: buf[i + 3] << 8 | buf[i + 4],
				width: buf[i + 5] << 8 | buf[i + 6]
			};
		}
		i += len;
	}
}
const SETTLE_MS = 1e4;
/** Session of a tab the user shared and no session has used yet. */
const SHARED = "*";
const ITEMS_SHOWN = 80;
const WEB_URL = /^(https?|file):/i;
function checkUrl(url, harnessUrl) {
	const trimmed = url.trim();
	const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
	let parsed;
	try {
		parsed = new URL(withScheme);
	} catch {
		throw new Error(`Not a web address: ${url}`);
	}
	if (!WEB_URL.test(parsed.protocol) && parsed.href !== "about:blank") throw new Error("Only http(s) and file pages can be opened in the background browser.");
	if (harnessUrl && parsed.origin === new URL(harnessUrl).origin) throw new Error("DeepSeek Harness itself cannot be opened in the background browser.");
	return parsed.href;
}
/** One line per numbered control. */
function formatItems(snap, limit = ITEMS_SHOWN) {
	return snap.items.slice(0, limit).map((item) => {
		const flags = [
			item.value !== void 0 ? `value="${item.value}"` : "",
			item.checked !== void 0 ? item.checked ? "checked" : "unchecked" : "",
			item.password ? "password" : "",
			item.disabled ? "disabled" : "",
			item.offscreen ? "offscreen" : ""
		].filter(Boolean).join(" ");
		return `[${item.id}] ${item.role} "${item.name}"${flags ? ` ${flags}` : ""}`;
	});
}
function describeSnapshot(tab, snap, limit = ITEMS_SHOWN) {
	const pos = snap.scrollH > snap.vh ? `, scrolled ${snap.scrollY}/${Math.max(0, snap.scrollH - snap.vh)}` : "";
	const head = `Tab ${tab.key} (${tab.lane === "agent" ? "agent browser" : "your browser"}): "${snap.title.slice(0, 80)}" — ${snap.url.slice(0, 200)} (viewport ${snap.vw}x${snap.vh}${pos})`;
	const lines = formatItems(snap, limit);
	const more = snap.items.length > limit || snap.truncated ? `\n… more controls: pass all: true or scroll to see them.` : "";
	return lines.length ? `${head}\n${lines.join("\n")}${more}` : `${head}\n(no controls in view)`;
}
var BrowserLanes = class BrowserLanes {
	o;
	tabs = /* @__PURE__ */ new Map();
	count = 0;
	wired = /* @__PURE__ */ new WeakSet();
	/** Tabs that went away under a session (key -> why), so its next call is told instead of "no tab t4". */
	gone = /* @__PURE__ */ new Map();
	constructor(o) {
		this.o = o;
	}
	/** Which lane a new tab goes to. */
	pick(prefer) {
		const setting = this.o.settings().browserLane;
		if (setting === "off") throw new Error("The background browser is turned off in settings.");
		const extension = this.o.extension?.connection && !this.o.extension.connection.closed;
		const want = prefer ?? (setting === "auto" ? extension ? "extension" : "agent" : setting);
		if (want === "extension" && !extension) throw new Error("The browser extension is not connected. Install it from the plugin settings (浏览器 → 安装扩展) and keep that browser open, or use the agent browser (lane: \"agent\").");
		return want;
	}
	get extensionProduct() {
		return this.o.extension?.connection && !this.o.extension.connection.closed ? this.o.extension.product : void 0;
	}
	async connection(lane) {
		let conn;
		if (lane === "agent") {
			const run = () => this.o.agent.connect();
			conn = this.o.agent.running || !this.o.keepForeground ? await run() : await this.o.keepForeground(run, () => this.o.agent.info?.pid);
		} else {
			conn = this.o.extension?.connection;
			if (!conn || conn.closed) throw new Error("The browser extension disconnected.");
		}
		if (!this.wired.has(conn)) {
			this.wired.add(conn);
			conn.on((event) => this.event(lane, event));
			conn.onClose(() => {
				for (const [key, tab] of this.tabs) {
					if (tab.lane !== lane) continue;
					this.markGone(tab, lane === "agent" ? "the agent browser was closed" : "the browser (or its DeepSeek Harness extension) was closed");
					this.tabs.delete(key);
				}
			});
			await conn.send("Target.setDiscoverTargets", { discover: true }).catch(() => void 0);
		}
		return conn;
	}
	byTarget(lane, targetId) {
		for (const tab of this.tabs.values()) if (tab.lane === lane && tab.targetId === targetId) return tab;
	}
	bySession(sessionId) {
		if (!sessionId) return void 0;
		for (const tab of this.tabs.values()) if (tab.sessionId === sessionId) return tab;
	}
	/** Start listening to a connection that just came up (the extension), so tabs the user shares are known before they are used. */
	async wire(lane) {
		await this.connection(lane);
	}
	event(lane, e) {
		const p = e.params;
		if (e.method === "DSH.tabShared") {
			const info = p.targetInfo;
			const harness = this.o.settings().harnessUrl;
			if (info?.url && harness && info.url.toLowerCase().startsWith(harness.toLowerCase())) return;
			if (info && !this.byTarget(lane, info.targetId)) Object.assign(this.add(lane, info.targetId, SHARED, info.url ?? "", info.title ?? ""), {
				loading: false,
				shared: true,
				visible: true
			});
			return;
		}
		if (e.method === "Target.targetCreated") {
			const info = p.targetInfo;
			if (!info || info.type !== "page" || !info.openerId) return;
			const opener = this.byTarget(lane, info.openerId);
			if (!opener || this.byTarget(lane, info.targetId)) return;
			const tab = this.add(lane, info.targetId, opener.session, info.url ?? "", info.title ?? "");
			opener.opened.push(tab.key);
			return;
		}
		if (e.method === "Target.targetDestroyed" || e.method === "Target.detachedFromTarget") {
			const tab = e.method === "Target.targetDestroyed" ? this.byTarget(lane, String(p.targetId)) : this.bySession(String(p.sessionId));
			if (!tab) return;
			if (e.method === "Target.targetDestroyed") {
				this.markGone(tab, "it was closed");
				this.tabs.delete(tab.key);
			} else {
				delete tab.sessionId;
				delete tab.world;
			}
			return;
		}
		if (e.method === "Target.targetInfoChanged") {
			const info = p.targetInfo;
			const tab = info ? this.byTarget(lane, info.targetId) : void 0;
			if (tab && info) {
				tab.url = info.url ?? tab.url;
				tab.title = info.title ?? tab.title;
			}
			return;
		}
		const tab = this.bySession(e.sessionId);
		if (!tab) return;
		const mainFrame = (id) => tab.frameId !== void 0 && id === tab.frameId;
		switch (e.method) {
			case "Page.javascriptDialogOpening":
				tab.dialog = {
					type: String(p.type ?? "alert"),
					message: String(p.message ?? "").slice(0, 300)
				};
				break;
			case "Page.javascriptDialogClosed":
				delete tab.dialog;
				break;
			case "Page.frameStartedLoading":
				if (mainFrame(p.frameId)) tab.loading = true;
				break;
			case "Page.frameStoppedLoading":
				if (mainFrame(p.frameId)) tab.loading = false;
				break;
			case "Page.frameNavigated": {
				const frame = p.frame;
				if (frame && !frame.parentId) {
					delete tab.world;
					tab.navigations++;
					if (frame.url) tab.url = frame.url;
				}
				break;
			}
			case "Runtime.executionContextsCleared": delete tab.world;
		}
	}
	markGone(tab, why) {
		tab.gone = why;
		if (!tab.closing) this.gone.set(tab.key, {
			session: tab.session,
			why
		});
	}
	/** Why a tab of this session is gone, as an error for the action that wanted it. */
	goneError(key, why) {
		return /* @__PURE__ */ new Error(`Tab ${key} is gone: ${why}, most likely by the user. Do not retry it. If the task still needs the page, open it again with action "open" (it starts fresh: re-check what was already done there), or ask the user whether to continue.`);
	}
	add(lane, targetId, session, url, title) {
		const tab = {
			key: `t${++this.count}`,
			lane,
			targetId,
			session,
			url,
			title,
			loading: true,
			opened: [],
			shotScale: 1,
			navigations: 0
		};
		this.tabs.set(tab.key, tab);
		return tab;
	}
	list(session) {
		return [...this.tabs.values()].filter((tab) => tab.session === session || tab.session === SHARED);
	}
	get(session, key) {
		const mine = this.list(session);
		if (key === void 0 || key === "") {
			if (mine.length === 1) {
				if (mine[0].session === SHARED) mine[0].session = session;
				return mine[0];
			}
			if (mine.length === 0) throw new Error("No background tab yet: open one with action \"open\".");
			throw new Error(`Several tabs are open (${mine.map((tab) => tab.key).join(", ")}): pass tab.`);
		}
		const tab = this.tabs.get(key);
		const gone = tab ? void 0 : this.gone.get(key);
		if (gone?.session === session) throw this.goneError(key, gone.why);
		if (tab?.session === SHARED) tab.session = session;
		if (!tab || tab.session !== session) throw new Error(`No tab ${key} in this session; open tabs: ${mine.map((t) => t.key).join(", ") || "none"}.`);
		return tab;
	}
	async attach(tab) {
		if (tab.gone) throw this.goneError(tab.key, tab.gone);
		const conn = await this.connection(tab.lane);
		if (!tab.sessionId) {
			tab.sessionId = (await conn.send("Target.attachToTarget", {
				targetId: tab.targetId,
				flatten: true
			}).catch((error) => {
				if (/not opened by DeepSeek Harness or shared/i.test(String(error))) throw new Error(`Tab ${tab.key} is no longer shared with DeepSeek Harness: the user closed the browser's debugging bar or stopped sharing the tab. Do not retry it: open the page again with action "open" (lane "user"), or ask the user to share the tab from the extension's popup.`);
				throw error;
			})).sessionId;
			await conn.send("Page.enable", {}, tab.sessionId);
			await conn.send("Emulation.setFocusEmulationEnabled", { enabled: true }, tab.sessionId).catch(() => void 0);
			const tree = await conn.send("Page.getFrameTree", {}, tab.sessionId);
			tab.frameId = tree.frameTree.frame.id;
			tab.url = tree.frameTree.frame.url;
			tab.loading = false;
		}
		return {
			conn,
			sessionId: tab.sessionId
		};
	}
	async evaluate(tab, expression, retry = true) {
		const { conn, sessionId } = await this.attach(tab);
		if (tab.world === void 0) tab.world = (await conn.send("Page.createIsolatedWorld", {
			frameId: tab.frameId,
			worldName: "dsh-computer-use"
		}, sessionId)).executionContextId;
		try {
			const res = await conn.send("Runtime.evaluate", {
				expression,
				contextId: tab.world,
				returnByValue: true,
				awaitPromise: true
			}, sessionId);
			if (res.exceptionDetails) throw new Error(`Page script failed: ${res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? "error"}`);
			return res.result?.value;
		} catch (error) {
			if (retry && /context|Execution context|Cannot find/i.test(String(error))) {
				delete tab.world;
				return this.evaluate(tab, expression, false);
			}
			throw error;
		}
	}
	/** Wait for a navigation or load the last action started to finish (up to 10 s). */
	async settle(tab, signal, navigatedFrom) {
		await setTimeout$1(250, void 0, signal ? { signal } : void 0);
		const until = Date.now() + SETTLE_MS;
		if (navigatedFrom !== void 0) while (tab.navigations === navigatedFrom && Date.now() < until - 5e3 && !tab.dialog) await setTimeout$1(100, void 0, signal ? { signal } : void 0);
		while (Date.now() < until) {
			if (tab.dialog) return;
			const state = await this.evaluate(tab, "document.readyState").catch(() => "loading");
			if (state === "complete" || state === "interactive" && !tab.loading) return;
			await setTimeout$1(200, void 0, signal ? { signal } : void 0);
		}
	}
	blockedByDialog(tab) {
		if (tab.dialog) throw new Error(`A ${tab.dialog.type} dialog is open in ${tab.key}: "${tab.dialog.message}". Answer it with action "dialog" (accept true/false) first.`);
	}
	async open(session, url, prefer, signal) {
		const href = checkUrl(url, this.o.settings().harnessUrl);
		const lane = this.pick(prefer);
		const { targetId } = await (await this.connection(lane)).send("Target.createTarget", {
			url: href,
			background: true
		});
		const tab = this.byTarget(lane, targetId) ?? this.add(lane, targetId, session, href, "");
		tab.session = session;
		await this.attach(tab);
		if (href !== "about:blank") {
			const until = Date.now() + 5e3;
			while (Date.now() < until && !tab.dialog) {
				const at = await this.evaluate(tab, "location.href").catch(() => "about:blank");
				if (!/^about:blank/.test(at)) break;
				await setTimeout$1(100, void 0, signal ? { signal } : void 0);
			}
		}
		await this.settle(tab, signal);
		return tab;
	}
	async snapshot(tab, all = false) {
		this.blockedByDialog(tab);
		const snap = await this.evaluate(tab, snapshotScript(all, all ? 400 : 150));
		tab.url = snap.url;
		tab.title = snap.title;
		return snap;
	}
	/** Text describing the tab now, for an action's result. */
	async report(tab, withControls) {
		const lines = [];
		if (tab.dialog) lines.push(`${/^[aeiou]/i.test(tab.dialog.type) ? "An" : "A"} ${tab.dialog.type} dialog is open: "${tab.dialog.message}". Answer it with action "dialog".`);
		if (tab.opened.length) {
			lines.push(`The page opened new tab${tab.opened.length > 1 ? "s" : ""} ${tab.opened.join(", ")} (pass tab to work there).`);
			tab.opened = [];
		}
		if (!tab.dialog) {
			if (withControls) lines.push(describeSnapshot(tab, await this.snapshot(tab)));
			else {
				const info = await this.evaluate(tab, "({ title: document.title, url: location.href })").catch(() => ({
					title: tab.title,
					url: tab.url
				}));
				lines.push(`Tab ${tab.key}: "${info.title.slice(0, 80)}" — ${info.url.slice(0, 200)}`);
			}
		}
		return lines.join("\n");
	}
	/**
	* Input that opens alert / confirm / prompt does not return until the dialog
	* is answered: stop waiting as soon as one opens (the result reports it).
	*/
	async orDialog(tab, work) {
		work.catch(() => void 0);
		let done = false;
		const finished = work.then(() => {
			done = true;
		}, (error) => {
			done = true;
			if (!tab.dialog) throw error;
		});
		while (!done && !tab.dialog) await Promise.race([finished, setTimeout$1(50)]);
		if (done) await finished;
	}
	async mouse(tab, x, y, count = 1, button = "left") {
		const { conn, sessionId } = await this.attach(tab);
		await conn.send("Input.dispatchMouseEvent", {
			type: "mouseMoved",
			x,
			y
		}, sessionId);
		for (let i = 1; i <= count && !tab.dialog; i++) {
			await conn.send("Input.dispatchMouseEvent", {
				type: "mousePressed",
				x,
				y,
				button,
				clickCount: i
			}, sessionId);
			await this.orDialog(tab, conn.send("Input.dispatchMouseEvent", {
				type: "mouseReleased",
				x,
				y,
				button,
				clickCount: i
			}, sessionId, 6e4));
		}
	}
	async aim(tab, id) {
		const aim = await this.evaluate(tab, aimScript(id));
		if (!aim || aim.missing) throw new Error(`Control [${id}] is no longer on the page: take a new snapshot.`);
		if (aim.disabled) throw new Error(`${aim.role} "${aim.name}" [${id}] is disabled.`);
		if (aim.covered) throw new Error(`${aim.role} "${aim.name}" [${id}] is covered by ${aim.cover} (a popup or banner?): deal with that first.`);
		return aim;
	}
	async click(tab, target, options = {}) {
		this.blockedByDialog(tab);
		const before = tab.url;
		let what;
		let x, y;
		if (target.id !== void 0) {
			const aim = await this.aim(tab, target.id);
			x = aim.x;
			y = aim.y;
			what = `${aim.role} "${aim.name}" [${target.id}]`;
		} else if (target.x !== void 0 && target.y !== void 0) {
			x = target.x / tab.shotScale;
			y = target.y / tab.shotScale;
			what = `(${target.x}, ${target.y})`;
		} else throw new Error("click needs element (a control number from the snapshot) or coordinate.");
		const from = tab.navigations;
		await this.mouse(tab, x, y, options.count ?? 1, options.button ?? "left");
		await setTimeout$1(150);
		await this.settle(tab, options.signal, tab.loading ? from : void 0);
		const moved = tab.url !== before ? " The page navigated." : "";
		return `Clicked ${what}.${moved}`;
	}
	async type(tab, text, options = {}) {
		this.blockedByDialog(tab);
		const { conn, sessionId } = await this.attach(tab);
		const protect = this.o.settings().protectPasswords;
		let what = "the focused field";
		if (options.id !== void 0) {
			const aim = await this.aim(tab, options.id);
			if (protect && aim.password) throw new Error("Refused to type into a password field. Show the tab to the user (action \"show\") and ask them to type it, then continue.");
			what = `${aim.role} "${aim.name}" [${options.id}]`;
			if (!aim.editable) throw new Error(`${what} is not a text field: use click, or select for a drop-down.`);
			let focus = await this.evaluate(tab, focusScript(options.id, options.replace === true));
			if (!focus?.focused) {
				await this.mouse(tab, aim.x, aim.y);
				focus = await this.evaluate(tab, focusScript(options.id, options.replace === true));
			}
		} else {
			if (protect && await this.evaluate(tab, activeIsPasswordScript())) throw new Error("Refused to type into a password field. Show the tab to the user (action \"show\") and ask them to type it, then continue.");
			if (options.replace) await this.keys(tab, "ctrl+a");
		}
		if (text !== "") {
			const chunks = options.stream === true ? streamChunks(text) : [text];
			const delayMs = options.streamDelayMs ?? 28;
			let done = 0;
			const total = Array.from(text).length;
			for (const [index, chunk] of chunks.entries()) {
				if (options.signal?.aborted) throw new Error("Cancelled.");
				await conn.send("Input.insertText", { text: chunk }, sessionId);
				done += Array.from(chunk).length;
				if (chunks.length > 1) {
					if (index === 0 || index === chunks.length - 1 || index % 4 === 0) options.onProgress?.(done, total);
					if (index < chunks.length - 1 && delayMs > 0) await setTimeout$1(delayMs, void 0, { signal: options.signal }).catch((error) => {
						if (options.signal?.aborted) throw new Error("Cancelled.");
						throw error;
					});
				}
			}
		}
		if (options.submit) {
			await this.keys(tab, "Enter");
			await this.settle(tab, options.signal);
		}
		return `Typed ${text.length} characters into ${what}${options.replace ? " (replacing its text)" : ""}${options.submit ? " and pressed Enter" : ""}.`;
	}
	static COMMANDS = {
		a: "selectAll",
		c: "copy",
		v: "paste",
		x: "cut",
		z: "undo",
		y: "redo"
	};
	async keys(tab, text) {
		this.blockedByDialog(tab);
		const { conn, sessionId } = await this.attach(tab);
		for (const { def, modifiers } of parsePageKeys(text)) {
			const chord = (modifiers & 7) !== 0;
			const command = (modifiers & 2) !== 0 && def.key.length === 1 ? BrowserLanes.COMMANDS[def.key.toLowerCase()] : void 0;
			const base = {
				key: def.key,
				code: def.code,
				windowsVirtualKeyCode: def.vk,
				nativeVirtualKeyCode: def.vk,
				modifiers
			};
			if (tab.dialog) break;
			await this.orDialog(tab, conn.send("Input.dispatchKeyEvent", {
				type: def.text && !chord ? "keyDown" : "rawKeyDown",
				...base,
				...def.text && !chord ? {
					text: def.text,
					unmodifiedText: def.text
				} : {},
				...command ? { commands: [command] } : {}
			}, sessionId, 6e4));
			if (!tab.dialog) await conn.send("Input.dispatchKeyEvent", {
				type: "keyUp",
				...base
			}, sessionId);
		}
		return `Pressed ${text}.`;
	}
	async scroll(tab, direction, amount, id) {
		this.blockedByDialog(tab);
		const step = 100 * Math.max(1, Math.min(30, Math.round(amount)));
		const dx = direction === "right" ? step : direction === "left" ? -step : 0;
		const dy = direction === "down" ? step : direction === "up" ? -step : 0;
		const res = await this.evaluate(tab, scrollScript(id, dx, dy));
		await setTimeout$1(200);
		const where = res.box ? "the scrollable box" : "the page";
		return res.moved ? `Scrolled ${where} ${direction} (now at ${res.top}/${res.max}).` : `${where[0].toUpperCase()}${where.slice(1)} cannot scroll further ${direction} (at ${res.top}/${res.max}).`;
	}
	async select(tab, id, option) {
		this.blockedByDialog(tab);
		const res = await this.evaluate(tab, selectScript(id, option));
		if (res.missing) throw new Error(`Control [${id}] is no longer on the page: take a new snapshot.`);
		if (res.notSelect) throw new Error(`[${id}] is not a <select>: click it and pick the option instead.`);
		if (!res.chosen) throw new Error(`No option "${option}" in [${id}]. Options: ${(res.options ?? []).map((o) => `"${o}"`).join(", ")}`);
		return `Selected "${res.chosen}" in [${id}].`;
	}
	async navigate(tab, to, signal) {
		this.blockedByDialog(tab);
		const { conn, sessionId } = await this.attach(tab);
		const from = tab.navigations;
		if (to === "back" || to === "forward") await this.evaluate(tab, `history.${to}()`);
		else if (to === "reload") await conn.send("Page.reload", {}, sessionId);
		else {
			const href = checkUrl(to, this.o.settings().harnessUrl);
			const res = await conn.send("Page.navigate", { url: href }, sessionId);
			if (res.errorText) throw new Error(`Could not open ${href}: ${res.errorText}`);
		}
		await this.settle(tab, signal, from);
		return to === "back" || to === "forward" || to === "reload" ? `Went ${to}.` : `Opened ${to}.`;
	}
	async dialog(tab, accept, text) {
		if (!tab.dialog) return "No dialog is open.";
		const { conn, sessionId } = await this.attach(tab);
		const was = tab.dialog;
		await conn.send("Page.handleJavaScriptDialog", {
			accept,
			...text !== void 0 ? { promptText: text } : {}
		}, sessionId);
		delete tab.dialog;
		return `${accept ? "Accepted" : "Dismissed"} the ${was.type} "${was.message.slice(0, 80)}".`;
	}
	async read(tab) {
		this.blockedByDialog(tab);
		return this.evaluate(tab, textScript());
	}
	/** The page text with its DOM-change counter and the user's last input in it (for wait). */
	async probe(tab) {
		this.blockedByDialog(tab);
		return this.evaluate(tab, waitProbeScript());
	}
	async screenshot(tab) {
		this.blockedByDialog(tab);
		const { conn, sessionId } = await this.attach(tab);
		const v = (await conn.send("Page.getLayoutMetrics", {}, sessionId)).cssVisualViewport;
		const s = this.o.settings();
		const scale = Math.min(1, s.maxLongEdge / Math.max(v.clientWidth, v.clientHeight));
		const rawDpr = await this.evaluate(tab, "window.devicePixelRatio || 1").catch(() => 1);
		const dpr = typeof rawDpr === "number" && Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1;
		const shot = await conn.send("Page.captureScreenshot", {
			format: "jpeg",
			quality: s.jpegQuality,
			clip: {
				x: v.pageX,
				y: v.pageY,
				width: v.clientWidth,
				height: v.clientHeight,
				scale: scale / dpr
			}
		}, sessionId, 2e4);
		const data = Buffer.from(shot.data, "base64");
		const actual = jpegSize(data);
		const width = actual?.width ?? Math.round(v.clientWidth * scale);
		const height = actual?.height ?? Math.round(v.clientHeight * scale);
		tab.shotScale = actual && v.clientWidth > 0 ? actual.width / v.clientWidth : scale;
		return {
			data,
			width,
			height
		};
	}
	async close(tab) {
		const conn = await this.connection(tab.lane);
		tab.closing = true;
		await conn.send("Target.closeTarget", { targetId: tab.targetId }).catch(() => void 0);
		this.tabs.delete(tab.key);
		return `Closed tab ${tab.key}.`;
	}
	/** Put the tab in front of the user (a login, a CAPTCHA, something to look at). */
	async show(tab, visible, screen) {
		const conn = await this.connection(tab.lane);
		tab.visible = visible;
		if (tab.lane === "extension") {
			await conn.send("DSH.showTab", {
				targetId: tab.targetId,
				visible
			});
			return visible ? `Tab ${tab.key} is now in front in the user's browser.` : `Left tab ${tab.key} in the background.`;
		}
		const { windowId } = await conn.send("Browser.getWindowForTarget", { targetId: tab.targetId });
		if (visible) {
			const width = Math.min(1280, screen.width - 80), height = Math.min(900, screen.height - 80);
			await conn.send("Browser.setWindowBounds", {
				windowId,
				bounds: { windowState: "normal" }
			});
			await conn.send("Browser.setWindowBounds", {
				windowId,
				bounds: {
					left: screen.x + Math.round((screen.width - width) / 2),
					top: screen.y + Math.round((screen.height - height) / 2),
					width,
					height
				}
			});
			await conn.send("Target.activateTarget", { targetId: tab.targetId });
			const pid = this.o.agent.info?.pid;
			if (pid && this.o.focusPid) await this.o.focusPid(pid);
			return `The agent browser window with tab ${tab.key} is now on the user's screen. Call show with visible: false when they are done.`;
		}
		await conn.send("Browser.setWindowBounds", {
			windowId,
			bounds: { windowState: "normal" }
		});
		await conn.send("Browser.setWindowBounds", {
			windowId,
			bounds: {
				left: -32e3,
				top: -32e3
			}
		});
		return `The agent browser window is off screen again.`;
	}
	/** The session's turn ended or it was disposed: forget its tabs (they stay open in the browser). */
	forget(session) {
		for (const [key, gone] of this.gone) if (gone.session === session) this.gone.delete(key);
		for (const [key, tab] of this.tabs) {
			if (tab.session !== session) continue;
			if (tab.shared) tab.session = SHARED;
			else this.tabs.delete(key);
		}
	}
};
//#endregion
//#region lib/types/tools.js
/**
* Model-facing tools. Kept few and terse on purpose: every schema is sent with
* every request, and the old plugin's ~20 verbose tools cost a lot of tokens.
*/
function attachmentSchema() {
	return {
		type: "object",
		additionalProperties: false,
		properties: {
			attachmentId: {
				type: "string",
				required: true
			},
			mediaType: {
				type: "string",
				required: true
			},
			bytes: {
				type: "integer",
				required: true
			},
			width: {
				type: "integer",
				required: true
			},
			height: {
				type: "integer",
				required: true
			},
			name: { type: "string" },
			originalDimensions: {
				type: "object",
				additionalProperties: false,
				properties: {
					width: {
						type: "integer",
						required: true
					},
					height: {
						type: "integer",
						required: true
					}
				}
			}
		}
	};
}
/** windows list notes about the layout before the task. */
const ORIGIN = {
	opened: " | opened during this task",
	minimized: " | was minimized before this task",
	tray: " | was in the system tray before this task"
};
const output = {
	schema: {
		type: "object",
		additionalProperties: false,
		properties: {
			text: {
				type: "string",
				required: true
			},
			image: attachmentSchema()
		}
	},
	render: (_args, value) => value.image === void 0 ? [{
		type: "text",
		text: value.text
	}] : [{
		type: "text",
		text: value.text
	}, {
		type: "image",
		attachment: value.image
	}]
};
function toJson(ref) {
	return {
		attachmentId: String(ref.attachmentId),
		mediaType: ref.mediaType,
		bytes: ref.bytes,
		width: ref.width,
		height: ref.height,
		...ref.name === void 0 ? {} : { name: ref.name },
		...ref.originalDimensions === void 0 ? {} : { originalDimensions: {
			width: ref.originalDimensions.width,
			height: ref.originalDimensions.height
		} }
	};
}
/** A mouse action aimed by coordinate (not by target): only valid on the screen the model last saw. */
function usesScreenCoordinates(input) {
	if (input.target !== void 0 && input.target !== "") return false;
	return (input.action === "left_click" || input.action === "right_click" || input.action === "middle_click" || input.action === "double_click" || input.action === "triple_click" || input.action === "mouse_move" || input.action === "left_click_drag" || input.action === "scroll" || input.action === "left_mouse_down") && Array.isArray(input.coordinate);
}
/** How the foreground changed in a way that invalidates planned coordinates, or undefined. */
function screenChange(before, after) {
	if (!before || !after) return void 0;
	if (after.hwnd !== before.hwnd) return `the foreground switched to ${after.exe} ("${after.title.slice(0, 50)}") — a new window or dialog`;
	if (isBrowser(after) && after.title !== before.title) return `${after.exe} navigated to "${after.title.slice(0, 50)}"`;
}
/** Observation budget for element lists: every row stays short, and the list stops at a size the model can afford. */
const OBSERVATION_MAX_CHARS = 12e3;
const OBSERVATION_MAX_LINE = 300;
function capObservation(text, maxChars = OBSERVATION_MAX_CHARS, maxLine = OBSERVATION_MAX_LINE) {
	const lines = text.split("\n").map((line) => line.length > maxLine ? `${line.slice(0, maxLine - 1)}…` : line);
	const out = [];
	let used = 0;
	for (const [index, line] of lines.entries()) {
		if (index > 0 && used + line.length + 1 > maxChars) {
			out.push(`… ${lines.length - index} more lines omitted (output capped at ${Math.round(maxChars / 1e3)}k characters). Narrow it with query, role, hwnd or max.`);
			break;
		}
		out.push(line);
		used += line.length + 1;
	}
	return out.join("\n");
}
const SAME_SCREEN_TEXT = "The screen looks the same as in your previous screenshot.";
/**
* Whether the step should have changed the screen, so an unchanged one means it
* likely missed. Picking a field in the background (a window that is not active
* draws no caret or focus ring) and a wait that found its condition change nothing.
*/
function changeExpected(text) {
	return !/type now goes into it|^Text ".*" is (there|gone)|^Waited|^Window ".*" (is there|appeared|is gone)/m.test(text);
}
async function withShot(host, text, shot, call, view = "full") {
	if (shot === void 0) return { text };
	if (shot === "unchanged") return { text: `${text}
${changeExpected(text) ? UNCHANGED_TEXT : SAME_SCREEN_TEXT}` };
	if (!call.vision) return { text: `${text}\n(The current model cannot view images; use ui_elements to read the screen.)` };
	const ref = await host.saveImage(shot, "screenshot.jpg");
	if (view === "zoom") return {
		text,
		image: toJson(ref)
	};
	return {
		text: `${text}\nScreenshot ${shot.width}x${shot.height} attached; use its pixel coordinates for the next actions.`,
		image: toJson(ref)
	};
}
function card(title) {
	return {
		card: "generic",
		title,
		kind: "other"
	};
}
const coordinate = {
	type: "array",
	items: { type: "number" },
	description: "[x, y] in pixels of the latest screenshot."
};
/** Reads what a window says through UI Automation (falling back to CDP when enabled, then Windows OCR). */
async function windowText(computer, call, hwnd, tail) {
	const maxTail = Math.min(2e4, Math.max(200, Math.round(tail ?? 4e3)));
	const targetWin = hwnd === void 0 ? await computer.foreground().catch(() => void 0) : (await computer.windows().catch(() => [])).find((w) => w.hwnd === hwnd);
	if (targetWin) computer.assertReadable(call, targetWin, "read text from");
	const result = await (await computer.helperFor(call, targetWin, "read text from", false)).call("text", {
		...hwnd === void 0 ? {} : { hwnd },
		tail: maxTail
	}, 2e4);
	if (result.exe) computer.assertReadable(call, result, "read text from");
	const head = `${result.exe} — "${String(result.title ?? "").slice(0, 80)}"`;
	const onlyTitle = (result.text ?? "").trim() === String(result.title ?? "").trim();
	if (!result.text || result.source === "none" || onlyTitle) {
		const s = computer.settings();
		if (isBrowser(result) && (s.cdpEnabled || s.cdpPort > 0)) {
			const cdp = await readCdpText({
				...s.cdpPort > 0 ? { ports: [s.cdpPort] } : {},
				titleHint: result.title,
				...s.harnessUrl ? { harnessUrl: s.harnessUrl } : {},
				tail: maxTail
			}).catch(() => void 0);
			if (cdp && cdp.text.trim() !== "") return `${head}: ${cdp.text.length} characters (CDP fast-lane port ${cdp.port}).\n${cdp.text}`;
		}
		const ocr = await computer.ocr(hwnd).catch(() => void 0);
		if (ocr && ocr.text && ocr.text.trim() !== "") {
			const sliced = ocr.text.length > maxTail ? ocr.text.slice(-maxTail) : ocr.text;
			return `${head}: ${ocr.text.length > maxTail ? `last ${sliced.length} of ${ocr.text.length} characters` : `${ocr.text.length} characters`} (Windows OCR, ${ocr.language || "auto"}).\n${sliced}`;
		}
		return `${head}: this window exposes no readable text; use a screenshot.`;
	}
	return `${head}: ${result.truncated ? `last ${result.text.length} of ${result.length} characters` : `${result.length} characters`}${result.source === "labels" ? " (visible labels, top to bottom)" : ""}.\n${result.text}`;
}
const actionProperties = {
	action: {
		type: "string",
		enum: [...ACTIONS],
		required: true,
		description: "What to do."
	},
	coordinate,
	start_coordinate: {
		...coordinate,
		description: "Drag start [x, y] (left_click_drag)."
	},
	text: {
		type: "string",
		description: "type: text to enter. key/hold_key: xdotool-style keys, e.g. \"ctrl+s\", \"Return\", \"alt+Tab\", \"ctrl+a Delete\". Clicks: optional modifier keys like \"ctrl\"."
	},
	modifiers: {
		type: "string",
		description: "Modifier keys held during a click or scroll, e.g. \"shift\" or \"ctrl+shift\"."
	},
	scroll_direction: {
		type: "string",
		enum: [
			"up",
			"down",
			"left",
			"right"
		]
	},
	scroll_amount: {
		type: "integer",
		description: "Wheel notches (default 3)."
	},
	duration: {
		type: "number",
		description: "Seconds for wait / hold_key (with until: the timeout, default 10)."
	},
	target: {
		type: "string",
		description: "Instead of coordinate: the visible name of a control in the foreground window or its open menu, e.g. \"保存\" or \"按钮:保存\", or a Set-of-Marks badge like \"#12\" from ui_elements({ marks: true }). Works for controls that were not in your last screenshot; waits up to 3 s for it. With type: clicks the field first."
	},
	label: {
		type: "string",
		description: "Click: the text/name of what you aim at (\"输出PDF\"); an off point moves onto it."
	},
	operation: {
		type: "string",
		enum: [
			"invoke",
			"focus",
			"set_checked",
			"expand",
			"collapse",
			"select",
			"set_value"
		],
		description: "ui_action: idempotent native UIA Control Pattern operation to run on target."
	},
	checked: {
		type: "boolean",
		description: "ui_action (set_checked): desired checked state (true = checked, false = unchecked)."
	},
	value: {
		type: "string",
		description: "ui_action (set_value): text value to set directly via UIA ValuePattern."
	},
	until: {
		type: "string",
		description: "wait: observe \"window:<title or exe part>\", \"target:<control name>\", or \"text:<window text>\" instead of waiting a fixed time."
	},
	gone: {
		type: "boolean",
		description: "wait until: wait for it to disappear instead (never a label that is always on the page). Ends early once the screen is still for 6s."
	},
	region: {
		type: "array",
		items: { type: "number" },
		description: "zoom: [x1, y1, x2, y2] in screenshot pixels."
	},
	force: {
		type: "boolean",
		description: "screenshot / zoom: capture and return a fresh image even when the pixels look identical to your previous view."
	},
	detail: {
		type: "string",
		enum: ["high", "low"],
		description: "Screenshot detail: \"high\" uses full configured resolution; \"low\" uses a smaller, cheaper image for quick visual confirmation."
	},
	replace: {
		type: "boolean",
		description: "type: select all (Ctrl+A) before entering replacement text."
	},
	feedback: {
		type: "string",
		enum: [
			"auto",
			"state",
			"diff",
			"screenshot",
			"none"
		],
		description: "After the action: auto (default; no screenshot after a verified ui_action), state/none (no screenshot), diff (UIA delta), screenshot (always)."
	}
};
const BATCH_ACTIONS = ACTIONS.filter((action) => action !== "screenshot");
function createTools(host) {
	const { computer } = host;
	const tools = [];
	tools.push(defineTool({
		name: "computer",
		description: "Control the Windows desktop with the mouse and keyboard, like a person. Coordinates are pixels of the latest screenshot (the plugin handles DPI and scaling). Clicks, typing, keys, scrolls and wait return a fresh screenshot automatically (taken once the screen settles), so do not call screenshot again right after. Prefer keyboard shortcuts when they are reliable. zoom shows a region at full resolution for small text.",
		parameters: actionProperties,
		output,
		timeoutMs: 18e5,
		async execute(args, exec) {
			const call = await host.context(exec);
			const input = args;
			return computer.lease.withLease(call.session, call.signal, async () => {
				try {
					const outcome = await computer.run(input, call);
					if (outcome.image) return withShot(host, outcome.text, outcome.image, call, input.action === "zoom" && !outcome.skipped ? "zoom" : "full");
					if (input.action === "screenshot" || input.action === "zoom") return { text: outcome.text };
					const fb = input.feedback ?? "auto";
					if (fb === "none" || fb === "state") return { text: outcome.text };
					if (fb === "auto" && input.action === "ui_action" && outcome.verified === true) return { text: `${outcome.text} (verified via UIA; skipped screenshot)` };
					if (fb === "diff") {
						const uiRes = await computer.helper.call("ui", {
							includeText: false,
							popups: true,
							maxNodes: 120
						}, 1e4).catch(() => void 0);
						if (uiRes && typeof uiRes.hwnd === "number" && Array.isArray(uiRes.elements)) {
							const delta = computer.uiDiff.diff({
								sessionId: call.session,
								hwnd: uiRes.hwnd,
								pid: uiRes.pid,
								queryProfile: "0:120"
							}, String(uiRes.title ?? ""), uiRes.elements);
							const summary = delta.isBaseline ? `${uiRes.elements.length} UI elements` : delta.added.length === 0 && delta.changed.length === 0 && delta.removed.length === 0 ? "UI tree unchanged" : `+${delta.added.length} added, ~${delta.changed.length} changed, -${delta.removed.length} removed`;
							return { text: `${outcome.text} [${uiRes.exe}: ${summary}]` };
						}
						return { text: outcome.text };
					}
					const shot = await computer.after([input], call, input.detail, fb === "screenshot");
					return withShot(host, shot === void 0 && input.action !== "wait" && input.action !== "cursor_position" ? `${outcome.text} ${await computer.describeForeground()}` : outcome.text, shot, call);
				} catch (error) {
					if (call.signal.aborted) await computer.releaseHeld();
					throw error;
				}
			});
		},
		presentCall: (args) => card(`电脑操作 · ${Computer.statusOf(args)}`)
	}));
	tools.push(defineTool({
		name: "computer_batch",
		description: "Run several computer actions in order in one call (or replay a saved macro by name), then get one screenshot (taken once the screen settles, so do not end with a wait). Stops at the first failing action, or before a coordinate action once another window or dialog takes the foreground or the browser navigates, and shows you the screen. The screen is not shown to you between actions, so for steps whose target only appears along the way (a menu item, a dialog button) use target instead of coordinate, and wait with until for a window or control to appear. Example: [key \"ctrl+s\", wait until \"window:另存为\", type target \"文件名\" text \"C:\\a.txt\", left_click target \"保存\"].",
		parameters: {
			actions: {
				type: "array",
				description: "Ordered actions, same fields as the computer tool (required unless macro is given). zoom is allowed only as the last action.",
				items: {
					type: "object",
					additionalProperties: false,
					properties: {
						...actionProperties,
						action: {
							...actionProperties.action,
							enum: BATCH_ACTIONS
						}
					}
				}
			},
			macro: {
				type: "string",
				description: "Name of a saved action macro (created via app_skill save_macro) to replay instead of passing actions."
			},
			params: {
				type: "object",
				additionalProperties: true,
				properties: {},
				description: "Parameter values for {{placeholder}} variables when replaying a macro."
			},
			finish: {
				type: "string",
				enum: [
					"screenshot",
					"text",
					"none"
				],
				description: "What to return after the actions: screenshot (default), text (what the foreground window says, read as text: cheaper and exact when you only need the words), or none."
			},
			detail: {
				type: "string",
				enum: ["high", "low"],
				description: "Detail for the final screenshot when finish is \"screenshot\": \"low\" uses a smaller, cheaper image for quick confirmation."
			}
		},
		output,
		timeoutMs: 18e5,
		async execute(args, exec) {
			const call = await host.context(exec);
			const rawArgs = args;
			let actions = rawArgs.actions;
			if (typeof rawArgs.macro === "string" && rawArgs.macro.trim() !== "") {
				if (!host.macros) throw new Error("Macro store is not available.");
				const saved = host.macros.get(rawArgs.macro);
				if (!saved) throw new Error(`No saved macro named "${rawArgs.macro}". Use app_skill list_macros to see available macros.`);
				actions = renderMacroActions(saved.actions, rawArgs.params ?? {});
			}
			const finish = rawArgs.finish ?? "screenshot";
			const detail = rawArgs.detail;
			if (!Array.isArray(actions) || actions.length === 0) throw new Error("actions must be a non-empty array (or pass a saved macro name).");
			if (actions.length > 30) throw new Error("At most 30 actions per batch.");
			return computer.lease.withLease(call.session, call.signal, async () => {
				let zoomed;
				let skippedImage;
				let endedWithZoom = false;
				const lines = [];
				let failure;
				const startWindow = await computer.foreground().catch(() => void 0);
				for (const [index, input] of actions.entries()) {
					if (input.action === "screenshot" || input.action === "zoom" && index !== actions.length - 1) {
						failure = `#${index + 1} ${input.action}: ${input.action === "zoom" ? "only allowed as the last action of a batch" : "not allowed in a batch"}.`;
						break;
					}
					if (index > 0 && usesScreenCoordinates(input)) {
						const change = screenChange(startWindow, await computer.foreground().catch(() => void 0));
						if (change) {
							failure = `#${index + 1} ${input.action} not run: ${change} since the batch started, so its coordinates may point at the wrong thing.`;
							break;
						}
					}
					try {
						const stepStart = Date.now();
						if (input.action === "zoom" && index > 0) await computer.settle(call.signal);
						const outcome = await computer.run(input, call);
						if (input.action === "zoom") {
							endedWithZoom = true;
							zoomed = outcome.image;
						}
						if (outcome.skipped) {
							skippedImage = outcome.image;
							failure = `#${index + 1} ${input.action} skipped: ${outcome.text}`;
							break;
						}
						lines.push(`#${index + 1} ${outcome.text}`);
						if (outcome.verification === "unconfirmed" && index < actions.length - 1) {
							failure = `#${index + 1} ${input.action} could not be confirmed; later actions depend on it.`;
							break;
						}
						await setTimeout$1(60, void 0, { signal: call.signal });
						if (computer.settings().pauseOnUserInput && !computer.isQuiet(call.session) && (computer.overlay.userTypedSince(stepStart - 1) || computer.overlay.hasUserActions?.())) {
							const notes = await computer.drainUserActionNotes();
							const kind = notes ? "intervened with mouse/keyboard" : "typed on the keyboard";
							failure = `#${index + 1} done, but the user ${kind} meanwhile; remaining actions stopped.${notes} Re-check the screen before continuing.`;
							break;
						}
					} catch (error) {
						if (call.signal.aborted) {
							await computer.releaseHeld();
							throw error;
						}
						failure = `#${index + 1} ${input.action} failed: ${error instanceof Error ? error.message : String(error)}`;
						break;
					}
				}
				const done = lines.join("\n");
				const summary = failure === void 0 ? `All ${actions.length} actions done.\n${done}` : `Stopped: ${failure}${done ? `\nCompleted before it:\n${done}` : ""}\nRemaining actions were skipped.`;
				if (endedWithZoom && failure === void 0) return zoomed ? withShot(host, summary, zoomed, call, "zoom") : { text: summary };
				if (failure === void 0 && finish === "none") return { text: `${summary}\n${await computer.describeForeground()}` };
				if (failure === void 0 && finish === "text") {
					await computer.settle(call.signal);
					return { text: `${summary}\n${await windowText(computer, call, void 0, void 0).catch((error) => `Could not read the window text: ${error instanceof Error ? error.message : String(error)}`)}` };
				}
				if (skippedImage) return withShot(host, summary, skippedImage, call);
				const waited = failure === void 0 && actions[actions.length - 1]?.action === "wait";
				const shot = call.vision && computer.settings().autoScreenshot ? await (waited ? Promise.resolve() : computer.settle(call.signal)).then(() => computer.freshShot(detail)) : void 0;
				return withShot(host, shot === void 0 ? `${summary}\n${await computer.describeForeground()}` : summary, shot, call);
			});
		},
		presentCall: (args) => card(`电脑操作 · 批量 ${args.actions?.length ?? 0} 步`)
	}));
	tools.push(defineTool({
		name: "open_application",
		description: "Open an app by name (e.g. \"Chrome\", \"记事本\", \"微信\", \"Excel\"), an .exe path, or a URL, or bring it to the front if it is already running. Faster and more reliable than clicking the taskbar or Start menu. Includes a screenshot when automatic screenshots are enabled and the model supports images.",
		parameters: {
			name: {
				type: "string",
				required: true,
				description: "App name as shown in the Start menu, an executable path, or an http(s) URL."
			},
			new_instance: {
				type: "boolean",
				description: "Open a separate browser window for a URL, or start another app instance. Use only when explicitly requested."
			}
		},
		output,
		timeoutMs: 18e5,
		async execute(args, exec) {
			const call = await host.context(exec);
			return computer.lease.withLease(call.session, call.signal, async () => {
				const text = await openApp(String(args.name ?? ""), args.new_instance === true, call);
				if (!call.vision || !computer.settings().autoScreenshot) return { text };
				await computer.settle(call.signal);
				return withShot(host, text, await computer.screenshot(), call);
			});
		},
		presentCall: (args) => card(`打开应用 · ${args.name ?? ""}`)
	}));
	/** Open an app or bring it forward; returns what happened, the foreground window and the app's skill notes. */
	async function openApp(rawName, newInstance, call) {
		{
			const name = rawName.trim();
			if (name === "") throw new Error("name is required.");
			if (isCommandInterpreter(name)) throw new Error(`Refused to launch command interpreter or script host "${name}" via open_application. Use the dedicated shell tool instead.`);
			const settings = computer.settings();
			const isUrl = /^https?:\/\//i.test(name);
			const appName = /^ms-settings:/i.test(name) ? "设置" : name;
			if (settings.accessMode === "per-app" && !isUrl && computer.access.missing(call.session, [appName]).length > 0) {
				const running = (await computer.windows()).find((win) => appMatches(appName, win)) ?? (await computer.backgroundApps(false)).find((win) => appMatches(appName, win));
				if (!running || !computer.access.isGranted(call.session, running)) {
					if (call.autoApprove !== true || normalizeApp(appName).includes("deepseek harness")) throw new Error(`"${appName}" is not granted for this session. Call request_access with ["${appName}"] first.`);
					computer.access.grant(call.session, [appName]);
				}
			}
			const run = await computer.overlay.begin(call.agent, `打开 ${name}`);
			await computer.overlay.yieldToUser(call.signal, false);
			const before = await computer.foreground();
			const quiet = computer.isQuiet(call.session);
			if (isUrl && !newInstance && before?.exe.toLowerCase() === "chrome.exe" && before.className.startsWith("Chrome_WidgetWin")) {
				const tab = await readBrowserTab(computer.helper, before);
				if (tab?.tab && typeof tab.url === "string") {
					const denial = computer.access.denial(call.session, before, call.autoApprove ? "allow-all" : settings.accessMode, settings.blockedApps, "open a new tab in");
					if (denial) throw new Error(denial);
					if (call.signal.aborted || !computer.overlay.isCurrentRun(run, call.agent)) throw new Error("Computer control changed or was cancelled before opening the tab.");
					if (settings.harnessUrl && isHarnessAddress(tab.url, settings.harnessUrl) && !computer.overlay.rememberWebHost(before, tab.tab)) throw new Error("The current browser shows another DeepSeek Harness session. Switch to the intended browser window before opening the URL.");
					const opened = await computer.helper.call("browser_open_tab", {
						hwnd: before.hwnd,
						pid: before.pid,
						tab: tab.tab,
						url: name
					}, 12e3);
					if (!opened?.tab || opened.tab === tab.tab) throw new Error("The browser did not confirm a separate work tab.");
					if (call.signal.aborted || !computer.overlay.isCurrentRun(run, call.agent)) throw new Error("The browser opened a tab, but computer control changed or was cancelled. It was not registered for control; do not repeat the open.");
					computer.overlay.rememberWorkTab(call.agent, before, opened.tab);
					if (settings.accessMode === "per-app" && call.autoApprove) computer.access.grant(call.session, [before.exe]);
					return `Opened ${name} in a new tab of the current ${before.exe} window. ${await computer.describeForeground()}${skillNote(call.session, name, before)}`;
				}
				throw new Error("Could not verify the current browser tab. Bring a regular browser tab into view and retry. Use new_instance only if a separate window is wanted.");
			}
			let how;
			let openedUrlWindow;
			let hiddenLaunch;
			const isUri = isUrl || /^[a-z][a-z0-9+.-]+:(?![\/])/i.test(name);
			const matches = (win) => !isHostWindow(win) && appMatches(name, win);
			const running = isUri || newInstance ? void 0 : before && matches(before) ? before : (await computer.windows()).find(matches);
			const hidden = running || isUri || newInstance ? void 0 : (await computer.backgroundApps(false)).find((win) => !isHostWindow(win) && appMatches(name, win));
			if (running && quiet) {
				const denial = computer.access.denial(call.session, running, settings.accessMode, settings.blockedApps, "focus");
				if (denial) throw new Error(denial);
				await computer.unminimizeQuietly(running);
				computer.setWork(running);
				how = `${running.exe} ("${running.title.slice(0, 60)}") is the work window now; it stays where it is (not brought to the front).`;
			} else if (running) {
				const denial = computer.access.denial(call.session, running, settings.accessMode, settings.blockedApps, "focus");
				if (denial) throw new Error(denial);
				how = (await computer.focus(running)).focused ? `Brought ${running.exe} ("${running.title.slice(0, 60)}") to the front.` : `Tried to bring ${running.exe} to the front, but Windows kept another window focused.`;
			} else if (hidden) {
				const restored = await computer.helper.call("tray_restore", { exe: hidden.exe }, 2e4);
				if (restored.window) computer.noteFromTray(restored.window.hwnd);
				how = restored.window ? `${hidden.exe} was already running in the system tray: restored its window from the tray icon (no second instance started).` : `${hidden.exe} is already running in the background${restored.icon ? " (system tray)" : ""}, but its window did not come back automatically. Open it from its notification-area icon (click ^ "show hidden icons" on the taskbar first). Do not launch it again (that starts a second instance and login), and never force its hidden window visible from a shell (Electron / Qt apps freeze).`;
			} else if (computer.mode(call.session) === "background" && !isUri && (hiddenLaunch = await backgroundTarget(name)) !== void 0) {
				const started = await computer.helper.call("desktop_launch", {
					path: hiddenLaunch.path,
					waitMs: 1e4
				}, 25e3);
				if (started.window) {
					computer.setWork(started.window);
					how = `Started "${hiddenLaunch.label}" on the background desktop: its window "${started.window.title.slice(0, 60)}" is the work window. The user cannot see it; work it with background actions and screenshots (they show this window alone), and close it (windows action close) when done. Its window cannot be moved to the user's screen.`;
				} else how = `Started "${hiddenLaunch.label}" on the background desktop (pid ${started.pid}), but it has shown no window yet: list windows in a moment. If it never shows one, it may hand off to an instance that is already running; then ask the user or use request_access with foreground: true.`;
			} else {
				const app = (isUri ? [] : await computer.helper.call("apps", {
					query: name,
					limit: 5
				}, 3e4))[0];
				const existing = isUrl ? new Set((await computer.windows()).map((win) => win.hwnd)) : void 0;
				const browser = isUrl ? await computer.helper.call("open_url", { url: name }) : void 0;
				if (app) await computer.helper.call("launch", { appId: app.id });
				else if (!isUrl) await computer.helper.call("launch", { target: name });
				how = app ? `Launched "${app.name}".` : isUrl ? `Requested a new browser window for ${name}.` : `Started "${name}".`;
				for (let i = 0; i < 80; i++) {
					await setTimeout$1(100, void 0, { signal: call.signal });
					const now = await computer.foreground();
					if (browser) {
						if (now?.exe.toLowerCase() === browser.exe && !existing.has(now.hwnd)) {
							openedUrlWindow = now;
							how = `Opened ${name} in a new browser window.`;
							const blankTitle = (t) => /^(?:$|无标题|untitled|new tab|新标签页|about:blank)(?:\s*[-–—].*)?$/i.test(t.trim());
							if (blankTitle(now.title)) for (let j = 0; j < 12; j++) {
								await setTimeout$1(200, void 0, { signal: call.signal });
								const cur = await computer.foreground().catch(() => void 0);
								if (!cur || cur.hwnd !== now.hwnd || !blankTitle(cur.title)) break;
							}
							break;
						}
						continue;
					}
					if (now && now.hwnd !== before?.hwnd && !isHostWindow(now) && !isTransientShell(now) && (now.exe.toLowerCase() !== "explorer.exe" || now.className === "CabinetWClass")) break;
					if (i >= 10 && i % 10 === 0 && !isUri) {
						const opened = (await computer.windows()).find((win) => !isHostWindow(win) && appMatches(name, win));
						if (opened) {
							await computer.focus(opened).catch(() => void 0);
							break;
						}
					}
				}
			}
			let fg = await computer.foreground();
			if (quiet && !running) {
				if (fg && !isHostWindow(fg) && fg.hwnd !== before?.hwnd) {
					computer.setWork(fg);
					if (before) {
						await computer.focus(before).catch(() => void 0);
						how += ` It is the work window now; the user's window ${before.exe} was put back in front.`;
					}
				}
			}
			if (quiet && running) fg = running;
			if (hiddenLaunch) fg = await computer.workWindow() ?? fg;
			if (fg && !isHostWindow(fg) && settings.accessMode === "per-app" && (isUrl ? openedUrlWindow?.hwnd === fg.hwnd && openedUrlWindow.pid === fg.pid : computer.access.missing(call.session, [appName]).length === 0)) computer.access.grant(call.session, [fg.exe]);
			const isOfficeApp = (exe, req) => /^(winword|excel|powerpnt|wps|et|wpp)(?:\.exe)?$/i.test(exe) || /^(word|excel|powerpoint|ppt|wps)$/i.test(req.trim());
			const officeTip = host.hasOfficePlugin?.() && isOfficeApp(fg?.exe ?? "", name) ? "\n(Tip: @copylee/dsh-office COM tools are active — prefer office_* tools for direct background Word/Excel/PowerPoint document editing instead of GUI clicks.)" : "";
			return `${how} ${await computer.describeForeground()}${officeTip}${skillNote(call.session, name, fg)}`;
		}
	}
	/**
	* What background mode can start on the hidden desktop: a desktop program
	* (an .exe, or a shortcut to one), or a Store app through its app execution
	* alias (Notepad, Paint...: packaged desktop apps run on the desktop they are
	* started on). Not a URL or an app without an alias (Calculator and other UWP
	* apps), which Windows starts on the user's desktop.
	*/
	async function backgroundTarget(name) {
		if (/^[a-z]:[\\/].+\.(exe|lnk)$/i.test(name)) return {
			path: name,
			label: name.split(/[\\/]/).pop() ?? name
		};
		const app = (await computer.helper.call("apps", {
			query: name,
			limit: 5
		}, 3e4).catch(() => []))[0];
		if (!app) return void 0;
		const m = /^(exe|lnk):(.+)$/i.exec(app.id);
		if (m) return {
			path: m[2],
			label: app.name
		};
		const alias = packageAlias(app.id, name);
		return alias ? {
			path: alias,
			label: app.name
		} : void 0;
	}
	/** The app execution alias of a Store app ("<PackageFamilyName>!App"), if its package has one. */
	function packageAlias(appId, query) {
		const family = /^([\w.-]+_[a-z0-9]{13})!/i.exec(appId)?.[1];
		const local = process.env.LOCALAPPDATA;
		if (!family || !local) return void 0;
		const dir = join(local, "Microsoft", "WindowsApps", family);
		let exes;
		try {
			exes = readdirSync(dir).filter((f) => /\.exe$/i.test(f));
		} catch {
			return;
		}
		const q = normalizeApp(query);
		const best = exes.find((f) => q !== "" && normalizeApp(f.replace(/\.exe$/i, "")) === q) ?? exes[0];
		return best ? join(dir, best) : void 0;
	}
	/** Skills already handed to a session, so each is attached once. */
	const told = /* @__PURE__ */ new Map();
	/** The app's skill, appended to open_application's result the first time in a session. */
	function skillNote(session, name, win) {
		const skill = host.skills?.find(name, win && !isHostWindow(win) ? win : void 0);
		if (!skill) return host.skills ? "\n(No app skill for this app yet: if you have to work out how it behaves, record the reusable part with app_skill append when you are done.)" : "";
		let seen = told.get(session);
		if (!seen) told.set(session, seen = /* @__PURE__ */ new Set());
		if (seen.has(skill.id)) return "";
		seen.add(skill.id);
		return `\n\nYour skill notes for ${skill.app} (app_skill; correct them if they turn out wrong):\n${skill.content}`;
	}
	/** Put back what the task changed: re-minimize restored windows, report the ones it opened. */
	async function tidy(call) {
		await computer.overlay.begin(call.agent, "整理窗口");
		const rows = (await computer.windows()).filter((win) => !isHostWindow(win));
		const minimized = [];
		for (const win of rows) {
			const origin = computer.origin(win);
			if (origin !== "minimized" && origin !== "tray") continue;
			await computer.helper.call("window_cmd", {
				hwnd: win.hwnd,
				op: "minimize"
			}).catch(() => {});
			minimized.push(`${win.exe} ("${win.title.slice(0, 40)}")`);
		}
		const opened = rows.filter((win) => computer.origin(win) === "opened");
		return { text: [minimized.length ? `Minimized again (they were minimized or in the tray before): ${minimized.join(", ")}.` : "Nothing to minimize again.", opened.length ? `Opened during this task, still open:\n${opened.map((win) => `hwnd=${win.hwnd} | ${win.exe} | "${win.title.slice(0, 60)}"`).join("\n")}\nClose the ones the user does not need (windows close); keep any that shows the result they asked for.` : "No windows opened during this task are left."].join("\n") };
	}
	tools.push(defineTool({
		name: "windows",
		description: "List top-level windows (with process .exe names), or focus / minimize / maximize / restore / close one. Use it to find the right window instead of guessing from titles; the \"DeepSeek Harness.exe\" window is your own chat UI.",
		parameters: {
			action: {
				type: "string",
				enum: [
					"list",
					"focus",
					"minimize",
					"maximize",
					"restore",
					"close",
					"tidy"
				],
				required: true,
				description: "tidy: bulk re-minimization. Use only when the user explicitly requests it, not as automatic cleanup."
			},
			hwnd: {
				type: "integer",
				description: "Window handle from list."
			},
			name: {
				type: "string",
				description: "Alternative to hwnd: exe or title fragment."
			}
		},
		output,
		async execute(args, exec) {
			const call = await host.context(exec);
			const { action, hwnd, name } = args;
			if (action === "list") {
				const rows = await computer.windows();
				const lines = await Promise.all(rows.map(async (win) => `hwnd=${win.hwnd} | ${win.exe} | "${win.title.slice(0, 70)}"${win.foreground ? " | FOREGROUND" : ""}${win.elevated ? " | elevated (admin)" : ""}${win.minimized ? " | minimized" : ` | ${await computer.windowBox(win)}`}${isHostWindow(win) ? " | (your own DeepSeek Harness chat window)" : ""}${ORIGIN[computer.origin(win) ?? ""] ?? ""}`));
				const tray = (await computer.backgroundApps()).filter((win) => win.tray && !isHostWindow(win));
				if (tray.length > 0) lines.push(`Running in the system tray without a window (open_application restores them; never relaunch them): ${tray.map((win) => `${win.exe} ("${win.title.slice(0, 30)}")`).join(", ")}`);
				return { text: lines.join("\n") || "No windows." };
			}
			return computer.lease.withLease(call.session, call.signal, async () => {
				if (action === "tidy") return tidy(call);
				const rows = await computer.windows();
				const target = hwnd !== void 0 ? rows.find((win) => win.hwnd === hwnd) : name ? rows.find((win) => !isHostWindow(win) && appMatches(name, win)) ?? rows.find((win) => !isHostWindow(win) && win.title.toLowerCase().includes(name.toLowerCase())) ?? rows.find((win) => appMatches(name, win)) : void 0;
				if (!target) throw new Error("Window not found; call windows with action \"list\". An app closed to the system tray has no window: bring it back with open_application.");
				const settings = computer.settings();
				const denial = computer.access.denial(call.session, target, settings.accessMode, settings.blockedApps, action);
				if (denial && action !== "minimize") throw new Error(denial);
				await computer.overlay.begin(call.agent, `窗口 ${action}`);
				await computer.overlay.yieldToUser(call.signal, false);
				if (action === "close") {
					if (computer.overlay.isRememberedWebWindow(target)) throw new Error("This window contains the protected DeepSeek Harness Web tab.");
					await computer.assertAllowed(call, target, "close");
				}
				let text;
				if (action === "focus" && computer.isQuiet(call.session)) {
					await computer.unminimizeQuietly(target);
					computer.setWork(target);
					text = `${target.exe} ("${target.title.slice(0, 60)}") is the work window now; it stays behind the user's windows and your screenshots draw it in.`;
				} else if (action === "focus") text = (await computer.focus(target, call)).focused ? `Focused ${target.exe} ("${target.title.slice(0, 60)}").` : `Windows refused to focus ${target.exe}; try clicking it.`;
				else {
					await (await computer.helperFor(call, target, action)).call("window_cmd", {
						hwnd: target.hwnd,
						op: action
					});
					text = `${action} ${target.exe} ("${target.title.slice(0, 60)}") done.`;
				}
				const shot = await computer.after([{ action: "key" }], call);
				return withShot(host, shot ? text : `${text} ${await computer.describeForeground()}`, shot, call);
			});
		},
		presentCall: (args) => card(args.action === "tidy" ? "整理窗口" : `窗口 · ${args.action ?? ""}`)
	}));
	tools.push(defineTool({
		name: "ui_elements",
		description: "Read the foreground window (or a window by hwnd) through Windows UI Automation, Set-of-Marks annotated screenshot, Windows OCR, or local Chromium CDP. Default: clickable/editable UIA controls with center coordinates. With diff: true: return only added/changed/removed controls since the previous UIA read of this window (saves tokens). With marks: true: attach a numbered Set-of-Marks screenshot so you can click/type by target \"#12\". With text: true: plain text (auto-falls back to CDP when enabled, then OCR). With ocr: true: Windows OCR lines + center coordinates. With cdp: true: inspect visible DOM elements when CDP is enabled in settings.",
		parameters: {
			hwnd: {
				type: "integer",
				description: "Window handle; default foreground window."
			},
			query: {
				type: "string",
				description: "Targeted UIA lookup: only return controls whose name or automationId contains this substring (fast C#-side filter)."
			},
			role: {
				type: "string",
				description: "Targeted UIA lookup: filter by UIA control role (e.g. \"Button\", \"Edit\", \"CheckBox\", \"TabItem\", \"MenuItem\")."
			},
			diff: {
				type: "boolean",
				description: "Incremental UIA diff: return only added, changed, and removed controls since the last read of this window (captures baseline on first call)."
			},
			marks: {
				type: "boolean",
				description: "Return a Set-of-Marks numbered screenshot alongside the element list so you can target controls by \"#1\", \"#2\", ..."
			},
			text: {
				type: "boolean",
				description: "Return the window's text content instead of the element list."
			},
			ocr: {
				type: "boolean",
				description: "Recognize visible text lines with center coordinates. Supply query to locate every exact occurrence of a label within those lines."
			},
			cdp: {
				type: "boolean",
				description: "Inspect visible DOM controls directly over a local Chrome/Edge CDP port when enabled in settings (falls back cleanly if unavailable)."
			},
			tail: {
				type: "integer",
				description: "text: how many characters from the end to return (default 4000, max 20000); new content is usually at the end."
			},
			include_text: {
				type: "boolean",
				description: "Also list static text elements."
			},
			max: {
				type: "integer",
				description: "Max elements (default 120)."
			}
		},
		output,
		timeoutMs: 3e4,
		async execute(args, exec) {
			const call = await host.context(exec);
			if (computer.overlay.isControlStopped?.(call.agent)) throw new Error(CONTROL_STOPPED_MESSAGE);
			const { hwnd: hwndArg, query, role, diff, marks, include_text: includeText, max, text, ocr, cdp, tail } = args;
			return computer.lease.withLease(call.session, call.signal, async () => {
				const hwnd = hwndArg ?? (computer.isQuiet(call.session) ? (await computer.workWindow())?.hwnd : void 0);
				const targetWin = hwnd === void 0 ? await computer.foreground().catch(() => void 0) : (await computer.windows().catch(() => [])).find((w) => w.hwnd === hwnd);
				if (targetWin) computer.assertReadable(call, targetWin, "read UI elements of");
				if (marks === true) {
					const h = await computer.helperFor(call, targetWin, "read UI elements of", false);
					const { window: win, elements, shot } = await computer.marks(hwnd, max ?? 120, h);
					if (win.exe) computer.assertReadable(call, win, "read UI elements of");
					const lines = [];
					for (const [index, el] of elements.entries()) {
						const num = el.mark ?? index + 1;
						const center = await computer.toModel({
							x: el.x + el.width / 2,
							y: el.y + el.height / 2
						});
						const flags = [
							el.password ? "password" : "",
							el.value !== void 0 ? `value="${el.value}"` : "",
							el.checked !== void 0 ? el.checked ? "checked" : "unchecked" : "",
							el.disabled ? "disabled" : "",
							el.editable ? "editable" : ""
						].filter(Boolean).join(" ");
						lines.push(`[#${num}] ${el.role} "${el.name}" @ (${center.x}, ${center.y})${flags ? ` ${flags}` : ""}`);
					}
					const head = `${win.exe ?? "window"} — "${String(win.title ?? "").slice(0, 80)}": ${elements.length} Set-of-Marks elements (use target "#<number>" to click or type; marks expire after the next action or window change).`;
					return withShot(host, lines.length ? `${head}\n${lines.join("\n")}` : head, shot, call);
				}
				if (cdp === true) {
					const s = computer.settings();
					if (!s.cdpEnabled && s.cdpPort <= 0) return { text: "Chromium CDP fast-lane is disabled in settings (cdpEnabled: false). Enable it in plugin settings or use ui_elements without cdp / ui_elements({ marks: true })." };
					const fg = targetWin ?? await computer.foreground().catch(() => void 0);
					if (fg) computer.assertReadable(call, fg, "read browser DOM of", true);
					const snap = await readCdpElements({
						...s.cdpPort > 0 ? { ports: [s.cdpPort] } : {},
						...fg?.title ? { titleHint: fg.title } : {},
						...s.harnessUrl ? { harnessUrl: s.harnessUrl } : {}
					}).catch(() => void 0);
					if (snap) {
						const limit = Math.min(200, Math.max(10, max ?? 120));
						const lines = snap.elements.slice(0, limit).map((el, i) => {
							const flags = [
								el.password ? "password" : "",
								el.value !== void 0 ? `value="${el.value}"` : "",
								el.editable ? "editable" : "",
								el.selector ? `selector=${el.selector}` : ""
							].filter(Boolean).join(" ");
							return `[${i}] ${el.role} "${el.name}" viewport=(${el.x + Math.round(el.width / 2)}, ${el.y + Math.round(el.height / 2)})${flags ? ` ${flags}` : ""}`;
						});
						return { text: `CDP (port ${snap.port}) — "${snap.title.slice(0, 80)}" (${snap.url}): ${snap.elements.length} DOM elements.\n${lines.join("\n")}` };
					}
					return { text: "No matching local Chromium CDP tab found (strict active-tab match; refusing to read unrelated tabs). Use ui_elements without cdp, or ui_elements({ marks: true }) / ui_elements({ ocr: true })." };
				}
				if (ocr === true) {
					const result = await computer.ocr(hwnd);
					if (result.exe) computer.assertReadable(call, result, "read OCR text from");
					const limit = Math.min(400, Math.max(10, max ?? 120));
					const lines = [];
					const label = query?.trim();
					const boxes = label ? ocrLabelBoxes(result.lines ?? [], label) : result.lines ?? [];
					for (const [index, line] of boxes.slice(0, limit).entries()) {
						const center = await computer.toModel({
							x: line.x + line.width / 2,
							y: line.y + line.height / 2
						});
						const context = "lineText" in line && typeof line.lineText === "string" && line.lineText !== line.text ? ` in "${line.lineText.slice(0, 120)}"` : "";
						lines.push(`[${index}] "${line.text}" @ (${center.x}, ${center.y})${center.offscreen ? " other display" : ""}${context}`);
					}
					const kind = label ? `OCR matches for "${label}"` : "OCR lines";
					const head = `${result.exe ?? "screen"} — "${String(result.title ?? "").slice(0, 80)}": ${boxes.length} ${kind} (${result.language || "auto"}).`;
					if (label && !boxes.length) return { text: head };
					return { text: lines.length ? `${head}\n${lines.join("\n")}` : `${head} No readable text found by Windows OCR.` };
				}
				if (text === true) return { text: await windowText(computer, call, hwnd, tail) };
				const trimmedQuery = typeof query === "string" ? query.trim() : "";
				const trimmedRole = typeof role === "string" ? role.trim() : "";
				const uiaHelper = await computer.helperFor(call, targetWin, "read UI elements of", false);
				if (trimmedQuery || trimmedRole) {
					const fast = await computer.findElements({
						...hwnd === void 0 ? {} : { hwnd },
						...trimmedQuery ? { query: trimmedQuery } : {},
						...trimmedRole ? { role: trimmedRole } : {},
						maxMatches: Math.min(120, Math.max(5, max ?? 24))
					}, uiaHelper);
					let elements;
					let winInfo;
					if (fast) {
						winInfo = fast;
						elements = fast.elements;
					} else {
						const fallback = await uiaHelper.call("ui", {
							...hwnd === void 0 ? {} : { hwnd },
							includeText: includeText === true,
							popups: true,
							maxNodes: Math.min(400, Math.max(10, max ?? 120))
						}, 2e4);
						winInfo = fallback;
						const qLow = trimmedQuery.toLowerCase();
						const rLow = trimmedRole.toLowerCase();
						elements = fallback.elements.filter((el) => (!rLow || el.role.toLowerCase() === rLow) && (!qLow || el.name.toLowerCase().includes(qLow) || (el.automationId?.toLowerCase().includes(qLow) ?? false))).slice(0, Math.min(120, Math.max(5, max ?? 24)));
					}
					if (winInfo.exe) computer.assertReadable(call, winInfo, "read UI elements of");
					const lines = [];
					for (const [index, el] of elements.entries()) {
						const center = await computer.toModel({
							x: el.x + el.width / 2,
							y: el.y + el.height / 2
						});
						const flags = [
							el.password ? "password" : "",
							el.value !== void 0 ? `value="${el.value}"` : "",
							el.checked !== void 0 ? el.checked ? "checked" : "unchecked" : "",
							el.disabled ? "disabled" : "",
							el.automationId ? `automationId=${JSON.stringify(el.automationId)}` : "",
							el.editable ? "editable" : ""
						].filter(Boolean).join(" ");
						lines.push(`[${index}] ${el.role} "${el.name}" @ (${center.x}, ${center.y})${flags ? ` ${flags}` : ""}`);
					}
					const filterDesc = [trimmedRole ? `role=${trimmedRole}` : "", trimmedQuery ? `query="${trimmedQuery}"` : ""].filter(Boolean).join(", ");
					const head = `${winInfo.exe ?? "window"} — "${String(winInfo.title ?? "").slice(0, 80)}": ${elements.length} matching elements (${filterDesc}).`;
					return { text: lines.length ? `${head}\n${lines.join("\n")}` : `${head} No matching controls found.` };
				}
				const maxNodes = Math.min(400, Math.max(10, max ?? 120));
				const result = await uiaHelper.call("ui", {
					...hwnd === void 0 ? {} : { hwnd },
					includeText: includeText === true,
					popups: true,
					maxNodes
				}, 2e4);
				if (result.exe) computer.assertReadable(call, result, "read UI elements of");
				const formatEl = async (prefix, el, suffix = "") => {
					const center = await computer.toModel({
						x: el.x + el.width / 2,
						y: el.y + el.height / 2
					});
					const flags = [
						el.password ? "password" : "",
						el.value !== void 0 ? `value="${el.value}"` : "",
						el.checked !== void 0 ? el.checked ? "checked" : "unchecked" : "",
						el.disabled ? "disabled" : "",
						el.automationId ? `automationId=${JSON.stringify(el.automationId)}` : "",
						el.focusable !== void 0 ? `focusable=${el.focusable}` : "",
						el.editable ? "editable" : "",
						center.offscreen ? "other display" : ""
					].filter(Boolean).join(" ");
					return `${prefix} ${el.role} "${el.name}" @ (${center.x}, ${center.y})${flags ? ` ${flags}` : ""}${suffix}`;
				};
				const winHwnd = typeof result.hwnd === "number" ? result.hwnd : targetWin?.hwnd;
				const diffScope = typeof winHwnd === "number" ? {
					sessionId: call.session,
					hwnd: winHwnd,
					pid: result.pid ?? targetWin?.pid,
					queryProfile: `${includeText === true ? "1" : "0"}:${maxNodes}`
				} : void 0;
				if (diff === true && diffScope) {
					const delta = computer.uiDiff.diff(diffScope, String(result.title ?? ""), result.elements);
					if (!delta.isBaseline) {
						const lines = [];
						if (delta.titleChanged) lines.push(`~ Title: "${String(delta.previousTitle ?? "").slice(0, 50)}" -> "${String(result.title ?? "").slice(0, 50)}"`);
						for (const el of delta.added) lines.push(await formatEl("+", el));
						for (const ch of delta.changed) lines.push(await formatEl("~", ch.element, ` [${ch.changes.join(", ")}]`));
						for (const el of delta.removed) lines.push(`- ${el.role} "${el.name}"`);
						const summary = `${result.exe} — "${String(result.title ?? "").slice(0, 80)}": diff +${delta.added.length} added, ~${delta.changed.length} changed, -${delta.removed.length} removed (${delta.unchangedCount} unchanged omitted).`;
						return { text: lines.length ? `${summary}\n${lines.join("\n")}` : `${summary} No UI control changes.` };
					}
				} else if (diffScope) computer.uiDiff.record(diffScope, String(result.title ?? ""), result.elements);
				const lines = [];
				for (const [index, el] of result.elements.entries()) lines.push(await formatEl(`[${index}]`, el));
				const head = `${result.exe} — "${String(result.title ?? "").slice(0, 80)}": ${result.elements.length} elements${diff === true ? " (baseline captured; next diff: true returns changes only)" : ""}.`;
				return { text: lines.length ? `${head}\n${lines.join("\n")}` : `${head} This window exposes no UI Automation elements; use ui_elements with ocr: true or screenshots.` };
			}).then((value) => text === true ? value : {
				...value,
				text: capObservation(value.text)
			});
		},
		presentCall: (args) => {
			const a = args;
			return card(a.marks ? "编号标图 (Set-of-Marks)" : a.cdp ? "CDP 读取网页元素" : a.ocr ? "OCR 识别文字" : a.diff ? "增量读取界面变化" : "读取界面元素");
		}
	}));
	tools.push(defineTool({
		name: "clipboard",
		description: "Read or write the clipboard text. Writes stay out of Windows clipboard history, and the user clipboard is restored when you finish. To enter long text, prefer computer type (it pastes for you); never set the clipboard from a shell.",
		parameters: {
			action: {
				type: "string",
				enum: ["read", "write"],
				required: true
			},
			text: {
				type: "string",
				description: "Text to write."
			}
		},
		output,
		async execute(args, exec) {
			const call = await host.context(exec);
			if (computer.overlay.isControlStopped?.(call.agent)) throw new Error(CONTROL_STOPPED_MESSAGE);
			const { action, text } = args;
			return computer.lease.withLease(call.session, call.signal, async () => {
				if (action === "write") {
					computer.clipboardAgent = call.agent;
					await computer.helper.call("clipboard_set", {
						text: text ?? "",
						agent: true
					});
					return { text: `Clipboard set (${(text ?? "").length} characters).` };
				}
				const fg = await computer.foreground().catch(() => void 0);
				if (fg && !isHostWindow(fg)) computer.assertReadable(call, fg, "read clipboard while focused on", true);
				const result = await computer.helper.call("clipboard_get");
				return { text: result.text === "" ? "Clipboard has no text." : `Clipboard text:\n${result.text.slice(0, 2e4)}` };
			});
		},
		presentCall: (args) => card(`剪贴板 · ${args.action === "write" ? "写入" : "读取"}`)
	}));
	tools.push(defineTool({
		name: "show_user",
		description: "Circle something on the user's screen with a short note: a password or code only they may enter, a choice that is theirs, a CAPTCHA, or the item you mean. wait: true pauses until they press continue and returns a fresh screenshot; prefer it to stopping and asking in chat.",
		parameters: {
			text: {
				type: "string",
				required: true,
				description: "Short note in the user's language, e.g. \"请在这里输入密码，输完点继续\"."
			},
			target: {
				type: "string",
				description: "Control to circle: visible name or \"#12\"."
			},
			region: {
				type: "array",
				items: { type: "number" },
				description: "Or [x1, y1, x2, y2] in screenshot pixels."
			},
			coordinate: {
				...coordinate,
				description: "Or [x, y] in screenshot pixels."
			},
			wait: {
				type: "boolean",
				description: "Wait for the user to press continue."
			},
			choices: {
				type: "array",
				items: { type: "string" },
				description: "Or 2-8 candidates to ring (names, \"#12\" or \"x1,y1,x2,y2\"); the user clicks one and you get which. text is the question."
			}
		},
		output,
		timeoutMs: 18e5,
		async execute(args, exec) {
			const call = await host.context(exec);
			const input = args;
			const text = String(input.text ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
			if (text === "") throw new Error("show_user needs text: what the user should look at or do.");
			const choices = Array.isArray(input.choices) ? input.choices.map((c) => String(c ?? "").trim()).filter((c) => c !== "") : [];
			if (Array.isArray(input.choices) && (choices.length < 2 || choices.length > 8)) throw new Error("choices needs 2 to 8 candidates.");
			return computer.lease.withLease(call.session, call.signal, async () => {
				await computer.overlay.begin(call.agent, `圈给你看：${text}`);
				if (choices.length > 0) {
					const rects = [];
					for (const choice of choices) {
						const nums = /^\s*-?\d+(\.\d+)?\s*(,\s*-?\d+(\.\d+)?\s*){3}$/.test(choice) ? choice.split(",").map(Number) : void 0;
						const rect = await computer.calloutRect(nums ? { region: nums } : { target: choice }, call.signal);
						rects.push({
							...rect,
							label: nums ? "" : rect.label
						});
					}
					const blocker = computer.overlay.handOffBlocker();
					if (blocker) return { text: `${blocker} Offer these options there: ${choices.map((c, i) => `${i + 1}. ${c}`).join("; ")}.` };
					const answer = await computer.overlay.pick(rects, rects.map((r) => r.label), text, call.signal);
					await computer.drainUserActionNotes();
					let check = "";
					const picked = rects[answer.index];
					if (picked && picked.label !== "") {
						const now = await computer.calloutRect({ target: choices[answer.index] }, call.signal).catch(() => void 0);
						const moved = now && (Math.abs(now.x + now.width / 2 - (picked.x + picked.width / 2)) > Math.max(24, picked.width / 2) || Math.abs(now.y + now.height / 2 - (picked.y + picked.height / 2)) > Math.max(24, picked.height / 2));
						check = !now ? " It is no longer found on screen: take a screenshot before acting." : moved ? " It has moved since it was circled: take a screenshot before acting." : "";
					}
					return { text: pickResult(answer, rects.map((r) => r.label), choices, answer.ms) + check };
				}
				const rect = await computer.calloutRect(input, call.signal);
				const blocker = input.wait === true ? computer.overlay.handOffBlocker() : void 0;
				const wait = input.wait === true && blocker === void 0;
				await computer.helper.call("callout", {
					x: rect.x,
					y: rect.y,
					width: rect.width,
					height: rect.height,
					text,
					holdMs: wait ? 0 : 8e3
				});
				if (!wait) return { text: `Circled ${rect.label} for the user with the note "${text}" (shown for 8 s).${blocker ? ` ${blocker}` : ""}` };
				let ms;
				try {
					ms = await computer.overlay.handOff(text, call.signal);
				} finally {
					await computer.helper.call("callout_clear", {}).catch(() => {});
				}
				const notes = await computer.drainUserActionNotes();
				const result = `The user pressed continue after ${Math.max(1, Math.round(ms / 1e3))} s.${notes} Check the screen before going on.`;
				if (!call.vision) return { text: result };
				return withShot(host, result, await computer.screenshot(), call);
			});
		},
		presentCall: (args) => card(`圈给你看 · ${String(args.text ?? "").slice(0, 40)}`)
	}));
	tools.push(defineTool({
		name: "switch_display",
		description: "List displays or switch which display screenshots and coordinates refer to (multi-monitor setups).",
		parameters: { index: {
			type: "integer",
			description: "Display index to switch to; omit to just list."
		} },
		output,
		async execute(args, exec) {
			const call = await host.context(exec);
			if (computer.overlay.isControlStopped?.(call.agent)) throw new Error(CONTROL_STOPPED_MESSAGE);
			const { index } = args;
			if (index === void 0) return { text: (await computer.refreshDisplays()).map((d, i) => `${i}: ${d.width}x${d.height} at (${d.x}, ${d.y}), ${Math.round(d.dpi / 96 * 100)}% scale${d.primary ? ", primary" : ""}${i === computer.currentIndex ? " ← current" : ""}`).join("\n") };
			return computer.lease.withLease(call.session, call.signal, async () => {
				await computer.selectDisplay(index);
				const list = (await computer.refreshDisplays()).map((d, i) => `${i}: ${d.width}x${d.height} at (${d.x}, ${d.y}), ${Math.round(d.dpi / 96 * 100)}% scale${d.primary ? ", primary" : ""}${i === computer.currentIndex ? " ← current" : ""}`).join("\n");
				const shot = call.vision && computer.settings().autoScreenshot ? await computer.screenshot() : void 0;
				return withShot(host, `Switched to display ${index}.\n${list}`, shot, call);
			});
		},
		presentCall: () => card("切换显示器")
	}));
	tools.push(defineTool({
		name: "request_access",
		description: "Ask the user to let you control specific apps in this session (they approve in DeepSeek Harness). Call it before acting on an app, listing every app the task needs, e.g. [\"Chrome\", \"记事本\"]. Input to apps that are not granted is refused.",
		parameters: {
			apps: {
				type: "array",
				items: { type: "string" },
				description: "App names (Start-menu names or .exe names)."
			},
			foreground: {
				type: "boolean",
				description: "After NEEDS_FOREGROUND: ask for the foreground."
			},
			reason: {
				type: "string",
				description: "Why, shown to the user."
			}
		},
		output,
		async execute(args, exec) {
			const call = await host.context(exec);
			const apps = (args.apps ?? []).map(String).filter((app) => app.trim() !== "");
			if (args.foreground === true) {
				if (computer.settings().workMode !== "background") return { text: `Not in background mode (work mode is ${computer.settings().workMode}): no foreground grant is needed.` };
				computer.grantForeground(call.session);
				return { text: `The user let you use the foreground, mouse and keyboard for the rest of this turn (collaborative mode). Keep steps visible and short.${apps.length > 0 ? " Apps were not granted by this call: call request_access with apps separately if needed." : ""}` };
			}
			if (apps.length === 0) throw new Error("apps must list at least one app.");
			if (computer.settings().accessMode === "allow-all") return { text: "Access mode is \"allow all\": every app except DeepSeek Harness and blocked apps can be controlled. No approval needed." };
			if (apps.some((app) => normalizeApp(app).includes("deepseek harness"))) throw new Error("DeepSeek Harness itself cannot be controlled.");
			computer.access.grant(call.session, apps);
			return { text: `Granted for this session: ${computer.access.granted(call.session).join(", ")}. Open or focus them with open_application.` };
		},
		presentCall: (args) => card(`请求操控 · ${(args.apps ?? []).join("、")}`)
	}));
	if (host.skills) {
		const skills = host.skills;
		tools.push(defineTool({
			name: "app_skill",
			description: `Your notes and replayable action macros for operating specific apps (kept across sessions). open_application already returns the skill of the app it opens. Use "list"/"read"/"append"/"write" for reusable operating knowledge (shortcuts, quirks, never pixel coordinates). Use "save_macro"/"list_macros"/"delete_macro" to save parameterized computer_batch sequences (with {{param}} placeholders) that can be replayed via computer_batch({ macro, params }). Keep each skill under ${SKILL_MAX_CHARS} characters.`,
			parameters: {
				action: {
					type: "string",
					enum: [
						"list",
						"read",
						"append",
						"write",
						"save_macro",
						"list_macros",
						"delete_macro"
					],
					required: true
				},
				app: {
					type: "string",
					description: "App name (read / append / write), or optional app tag for save_macro."
				},
				content: {
					type: "string",
					description: "Markdown bullet points: the lines to add (append) or the whole skill (write)."
				},
				summary: {
					type: "string",
					description: "A few words on what the skill or macro covers."
				},
				macro: {
					type: "string",
					description: "Macro name (save_macro / delete_macro)."
				},
				actions: {
					type: "array",
					description: "Ordered computer_batch actions to save as a replayable macro (save_macro); supports {{param}} placeholders in text/target/until.",
					items: {
						type: "object",
						additionalProperties: false,
						properties: {
							...actionProperties,
							action: {
								...actionProperties.action,
								enum: BATCH_ACTIONS
							}
						}
					}
				}
			},
			output,
			isConcurrencySafe: () => false,
			async execute(args) {
				const { action, app, content, summary, macro, actions } = args;
				if (action === "list_macros") {
					const rows = host.macros?.list() ?? [];
					return { text: rows.length === 0 ? "No saved action macros yet." : rows.map((m) => `${m.name}${m.app ? ` [${m.app}]` : ""}${m.description ? ` — ${m.description}` : ""} (${m.actions.length} steps${m.params.length ? `, params: ${m.params.join(", ")}` : ""})`).join("\n") };
				}
				if (action === "save_macro") {
					if (!host.macros) throw new Error("Macro store is not available.");
					const saved = host.macros.save({
						name: String(macro ?? ""),
						...app ? { app } : {},
						...summary ? { description: summary } : {},
						actions: actions ?? []
					});
					return { text: `Saved macro "${saved.name}" (${saved.actions.length} steps${saved.params.length ? `, params: ${saved.params.join(", ")}` : ""}). Replay with computer_batch({ macro: ${JSON.stringify(saved.name)} }).` };
				}
				if (action === "delete_macro") {
					if (!host.macros) throw new Error("Macro store is not available.");
					const name = String(macro ?? "").trim();
					if (name === "") throw new Error("macro name is required.");
					return { text: host.macros.remove(name) ? `Deleted macro "${name}".` : `No macro named "${name}".` };
				}
				if (action === "list") {
					const rows = skills.list();
					return { text: rows.length === 0 ? "No app skills yet." : rows.map((skill) => `${skill.app}${skill.summary ? ` — ${skill.summary}` : ""} (${skill.content.length} chars)`).join("\n") };
				}
				const name = String(app ?? "").trim();
				if (name === "") throw new Error("app is required.");
				if (action === "read") {
					const skill = skills.find(name, await computer.foreground().catch(() => void 0));
					return { text: skill ? `Skill for ${skill.app}:\n${skill.content}` : `No skill for "${name}" yet. If you work out how this app behaves, record it with app_skill append.` };
				}
				const text = String(content ?? "").trim();
				if (text === "") throw new Error("content is required.");
				const fg = await computer.foreground().catch(() => void 0);
				const extra = {
					match: fg && !isHostWindow(fg) && appMatches(name, fg) && !/^applicationframehost/i.test(fg.exe) ? [fg.exe] : [],
					...summary ? { summary } : {}
				};
				const saved = action === "write" ? skills.save({
					app: name,
					content: text,
					...extra
				}, skills.find(name)?.id) : skills.append(name, text, extra);
				return { text: `Skill for ${saved.app} saved (${saved.content.length} of ${SKILL_MAX_CHARS} characters).` };
			},
			presentCall: (args) => {
				const a = args;
				const label = {
					list: "列表",
					read: "读取",
					append: "记录",
					write: "重写",
					save_macro: "保存宏",
					list_macros: "宏列表",
					delete_macro: "删除宏"
				}[a.action ?? ""] ?? "";
				const suffix = a.macro ?? a.app ?? "";
				return card(`应用技能 · ${label}${suffix ? ` · ${suffix}` : ""}`);
			}
		}));
	}
	tools.push(defineTool({
		name: "list_granted_applications",
		description: "List the apps you may control in this session.",
		parameters: {},
		output,
		isConcurrencySafe: () => true,
		async execute(_args, exec) {
			const call = await host.context(exec);
			if (computer.settings().accessMode === "allow-all") return { text: "Access mode is \"allow all\": every app except DeepSeek Harness and blocked apps." };
			const granted = computer.access.granted(call.session);
			return { text: granted.length ? `Granted: ${granted.join(", ")}` : "Nothing granted yet; call request_access." };
		},
		presentCall: () => card("已授权应用")
	}));
	if (host.browser) tools.push(browserTool(host, host.browser));
	return tools;
}
const BROWSER_ACTIONS = [
	"open",
	"snapshot",
	"click",
	"type",
	"key",
	"scroll",
	"select",
	"navigate",
	"read",
	"screenshot",
	"wait",
	"dialog",
	"show",
	"tabs",
	"close"
];
const BROWSER_LABEL = {
	open: "打开网页",
	snapshot: "读取网页控件",
	click: "点击网页",
	type: "网页输入",
	key: "网页按键",
	scroll: "滚动网页",
	select: "网页选择",
	navigate: "网页跳转",
	read: "读取网页文字",
	screenshot: "网页截图",
	wait: "等待网页",
	dialog: "处理网页对话框",
	show: "展示网页",
	tabs: "网页标签",
	close: "关闭网页"
};
/** Web pages in background tabs, without the user's screen, pointer or keyboard. */
function browserTool(host, lanes) {
	const { computer } = host;
	/** The user's own browser holds their logins: in per-app mode it must be granted like any app. */
	const checkGrant = (call, lane) => {
		if (lane !== "extension" || call.autoApprove) return;
		const s = computer.settings();
		const exe = /edg/i.test(lanes.extensionProduct ?? "") ? "msedge.exe" : "chrome.exe";
		const reason = computer.access.denial(call.session, {
			exe,
			title: ""
		}, s.accessMode, s.blockedApps, "work in");
		if (reason) throw new Error(`${reason} (the extension works in the user's own browser).`);
	};
	return defineTool({
		name: "browser",
		description: "Drive web pages in background or visible tabs (agent browser, or user browser via extension). Controls are numbered [n]. Use action \"wait\" (never shell sleep) for loading/streaming so the user can skip.",
		parameters: {
			action: {
				type: "string",
				enum: [...BROWSER_ACTIONS],
				required: true
			},
			tab: {
				type: "string",
				description: "Tab id (t1...)."
			},
			url: {
				type: "string",
				description: "open/navigate URL (or back|forward|reload)."
			},
			element: {
				type: "integer",
				description: "Control [n]."
			},
			coordinate,
			text: {
				type: "string",
				description: "type text, key combo, or select option."
			},
			replace: { type: "boolean" },
			submit: {
				type: "boolean",
				description: "Press Enter after type."
			},
			direction: {
				type: "string",
				enum: [
					"up",
					"down",
					"left",
					"right"
				]
			},
			amount: { type: "integer" },
			all: {
				type: "boolean",
				description: "Whole page snapshot."
			},
			accept: { type: "boolean" },
			visible: {
				type: "boolean",
				description: "open: true shows tab; show: false hides."
			},
			lane: {
				type: "string",
				enum: ["agent", "user"]
			},
			screenshot: { type: "boolean" },
			duration: {
				type: "number",
				description: "wait seconds (0.5–60, default 5)."
			},
			until: {
				type: "string",
				description: "wait text."
			},
			gone: {
				type: "boolean",
				description: "wait until text disappears."
			}
		},
		output,
		timeoutMs: 12e4,
		async execute(raw, exec) {
			const call = await host.context(exec);
			if (computer.overlay.isControlStopped?.(call.agent)) throw new Error(CONTROL_STOPPED_MESSAGE);
			const args = raw;
			const action = args.action;
			await computer.overlay.begin(call.agent, BROWSER_LABEL[action] ?? "浏览器");
			await computer.overlay.yieldToUser(call.signal, false);
			const withShotOf = async (tab, text) => {
				if (args.screenshot !== true && action !== "screenshot") return { text };
				if (!call.vision) return { text: `${text}\n(The current model cannot view images; use snapshot / read.)` };
				const shot = await lanes.screenshot(tab);
				const ref = await host.saveImage(shot, "page.jpg");
				return {
					text: `${text}\nPage screenshot ${shot.width}x${shot.height} attached (its pixels work as coordinate for click).`,
					image: toJson(ref)
				};
			};
			if (action === "tabs") {
				const mine = lanes.list(call.session);
				return { text: mine.length ? mine.map((tab) => `${tab.key} (${tab.lane === "agent" ? "agent browser" : "your browser"}): "${tab.title.slice(0, 60)}" — ${tab.url.slice(0, 160)}`).join("\n") : "No background tabs open." };
			}
			if (action === "open") {
				if (!args.url) throw new Error("open needs url.");
				const lane = lanes.pick(args.lane === "user" ? "extension" : args.lane === "agent" ? "agent" : void 0);
				checkGrant(call, lane);
				const tab = await lanes.open(call.session, args.url, lane, call.signal);
				let shown = "";
				if (args.visible === true) {
					const display = await computer.display();
					shown = `\n${await lanes.show(tab, true, display)}`;
				}
				return withShotOf(tab, `Opened in ${args.visible === true ? "visible" : "background"} tab ${tab.key}.${shown}\n${capObservation(await lanes.report(tab, true))}`);
			}
			const tab = lanes.get(call.session, args.tab);
			checkGrant(call, tab.lane);
			if (![
				"wait",
				"screenshot",
				"snapshot",
				"read"
			].includes(action)) computer.overlay.breakWaitChain?.();
			let done;
			let controls = true;
			switch (action) {
				case "snapshot": return withShotOf(tab, capObservation(describeSnapshot(tab, await lanes.snapshot(tab, args.all === true), args.all === true ? 300 : 80)));
				case "click": {
					const at = args.coordinate && args.coordinate.length === 2 ? {
						x: args.coordinate[0],
						y: args.coordinate[1]
					} : {};
					done = await lanes.click(tab, {
						...args.element !== void 0 ? { id: args.element } : {},
						...at
					}, { signal: call.signal });
					break;
				}
				case "type": {
					const text = args.text ?? "";
					const s = computer.settings();
					const watching = tab.visible === true && s.typingMode !== "paste" && (s.workMode === "collab" || s.workMode === "efficient");
					const preview = text.length > 18 ? `“${text.slice(0, 18)}…”` : text ? `“${text}”` : "";
					computer.overlay.beginTyping?.(preview);
					try {
						done = await lanes.type(tab, text, {
							...args.element !== void 0 ? { id: args.element } : {},
							replace: args.replace === true,
							submit: args.submit === true,
							signal: call.signal,
							stream: watching,
							...watching ? { onProgress: (count, total) => computer.overlay.beginTyping?.(`${count}/${total} 字${preview ? ` · ${preview}` : ""}`) } : {}
						});
					} finally {
						computer.overlay.endTyping?.();
					}
					break;
				}
				case "key":
					done = await lanes.keys(tab, args.text ?? "");
					break;
				case "scroll":
					done = await lanes.scroll(tab, args.direction ?? "down", args.amount ?? 5, args.element);
					break;
				case "select":
					if (args.element === void 0 || !args.text) throw new Error("select needs element and text (the option).");
					done = await lanes.select(tab, args.element, args.text);
					break;
				case "navigate":
					if (!args.url) throw new Error("navigate needs url (or back / forward / reload).");
					done = await lanes.navigate(tab, args.url, call.signal);
					break;
				case "dialog":
					done = await lanes.dialog(tab, args.accept !== false, args.text);
					break;
				case "read": {
					const page = await lanes.read(tab);
					return { text: capObservation(`Tab ${tab.key}: "${page.title.slice(0, 80)}" — ${page.url.slice(0, 200)}\n${page.text}`, OBSERVATION_MAX_CHARS, 400) };
				}
				case "screenshot": return withShotOf(tab, `Tab ${tab.key}: "${tab.title.slice(0, 80)}" — ${tab.url.slice(0, 200)}`);
				case "wait": {
					const WAIT_POLL_MS = 250, WAIT_SETTLE_MS = 1200, WAIT_UNCHANGED_MS = 2500, WAIT_USER_IDLE_MS = 1e3, WAIT_READ_FAIL_MS = 5e3;
					const seconds = Math.min(60, Math.max(.5, typeof args.duration === "number" && Number.isFinite(args.duration) ? args.duration : 5));
					const deadline = Date.now() + seconds * 1e3;
					const needle = typeof args.until === "string" && args.until.trim() !== "" ? args.until.trim().toLowerCase() : void 0;
					const gone = args.gone === true;
					const wait = computer.overlay.beginWait(call.signal, `tab:${tab.key}`);
					const sleepAbortable = (ms) => new Promise((resolve) => {
						if (ms <= 0 || wait.signal.aborted) {
							resolve();
							return;
						}
						const timer = setTimeout(() => {
							wait.signal.removeEventListener("abort", onAbort);
							resolve();
						}, ms);
						const onAbort = () => {
							clearTimeout(timer);
							resolve();
						};
						wait.signal.addEventListener("abort", onAbort, { once: true });
					});
					const started = Date.now();
					let failingSince;
					const readTab = async (fallback) => {
						try {
							const page = typeof lanes.probe === "function" ? await lanes.probe(tab) : await lanes.read(tab);
							failingSince = void 0;
							return page;
						} catch (error) {
							failingSince ??= Date.now();
							if (Date.now() - failingSince >= WAIT_READ_FAIL_MS || /no longer shared|dialog is open|is gone:/i.test(String(error))) throw error;
							return fallback;
						}
					};
					let lastPage;
					try {
						lastPage = await readTab({
							title: tab.title,
							url: tab.url,
							text: ""
						});
					} catch (error) {
						wait.done();
						throw error;
					}
					let lastText = lastPage.text;
					let lastMuts = lastPage.muts;
					let changed = false;
					let lastActivity = started;
					let reason = "";
					const userIdle = (page) => !page.input || !page.now || page.now - page.input >= WAIT_USER_IDLE_MS;
					try {
						await wait.ready;
						while (Date.now() < deadline && !wait.signal.aborted) {
							if (needle) {
								const found = lastPage.text.toLowerCase().includes(needle);
								if (gone ? !found : found) {
									reason = gone ? `"${args.until}" disappeared` : `found "${args.until}"`;
									break;
								}
							}
							await sleepAbortable(Math.min(WAIT_POLL_MS, Math.max(0, deadline - Date.now())));
							if (wait.signal.aborted) break;
							lastPage = await readTab(lastPage);
							const now = Date.now();
							if (needle) {
								const found = lastPage.text.toLowerCase().includes(needle);
								if (gone ? !found : found) {
									reason = gone ? `"${args.until}" disappeared` : `found "${args.until}"`;
									break;
								}
								continue;
							}
							if (lastPage.text !== lastText || lastPage.muts !== void 0 && lastPage.muts !== lastMuts) {
								if (lastPage.text !== lastText) changed = true;
								lastText = lastPage.text;
								lastMuts = lastPage.muts;
								lastActivity = now;
								continue;
							}
							if (!userIdle(lastPage)) continue;
							if (changed && now - lastActivity >= WAIT_SETTLE_MS && now - started >= 1200) {
								reason = "page updated and settled";
								break;
							}
							if (!changed && now - lastActivity >= WAIT_UNCHANGED_MS) {
								reason = `the page has not changed for ${(WAIT_UNCHANGED_MS / 1e3).toFixed(1)}s, so it is probably already done; check the text below, and wait again only if a reply has not started yet`;
								break;
							}
						}
						if (wait.controlStopped()) throw new Error(CONTROL_STOPPED_MESSAGE);
						if (call.signal.aborted) throw new Error("Cancelled.");
						if (wait.skipped()) {
							lastPage = await lanes.read(tab).catch(() => lastPage);
							reason = "skipped early at user request";
						}
					} finally {
						wait.done();
					}
					const elapsed = ((Date.now() - started) / 1e3).toFixed(1);
					return withShotOf(tab, capObservation(`${reason ? `Waited ${elapsed}s (${reason}).` : `Waited ${elapsed}s.`}\nTab ${tab.key}: "${lastPage.title.slice(0, 80)}" — ${lastPage.url.slice(0, 200)}\n${lastPage.text}`, OBSERVATION_MAX_CHARS, 400));
				}
				case "show": {
					const display = await computer.display();
					done = await lanes.show(tab, args.visible !== false, display);
					controls = false;
					break;
				}
				case "close": return { text: await lanes.close(tab) };
				default: throw new Error(`Unknown browser action: ${String(action)}`);
			}
			return withShotOf(tab, capObservation(`${done}\n${await lanes.report(tab, controls)}`));
		},
		presentCall: (args) => card(`浏览器 · ${BROWSER_LABEL[args.action] ?? ""}${args.url ? ` ${args.url}` : ""}`)
	});
}
//#endregion
//#region lib/types/hidden-desktop.js
/** Commands that only make sense on the user's own screen. */
const SCREEN_ONLY = /* @__PURE__ */ new Set([
	"focus",
	"move",
	"click",
	"button",
	"drag",
	"scroll",
	"keys",
	"type",
	"paste"
]);
var DesktopRouter = class {
	inner;
	hidden = /* @__PURE__ */ new Set();
	used = false;
	constructor(inner) {
		this.inner = inner;
	}
	/** Whether the agent has started anything on the background desktop in this run. */
	get active() {
		return this.used;
	}
	isHidden(hwnd) {
		return hwnd !== void 0 && this.hidden.has(hwnd);
	}
	async call(cmd, args = {}, timeoutMs) {
		if (cmd === "desktop_launch") {
			const result = await this.inner.call(cmd, args, timeoutMs);
			this.used = true;
			if (result.window) {
				result.window.hidden = true;
				this.hidden.add(result.window.hwnd);
			}
			return result;
		}
		if (cmd === "windows" && this.used) {
			const [mine, theirs] = await Promise.all([this.inner.call("windows", args, timeoutMs), this.inner.call("desktop_call", { request: { cmd: "windows" } }, timeoutMs).catch(() => [])]);
			this.hidden.clear();
			for (const row of theirs) {
				row.hidden = true;
				this.hidden.add(row.hwnd);
			}
			return [...mine, ...theirs];
		}
		const target = typeof args.hwnd === "number" ? args.hwnd : typeof args.printHwnd === "number" ? args.printHwnd : void 0;
		if (target === void 0 || !this.hidden.has(target)) return this.inner.call(cmd, args, timeoutMs);
		if (cmd === "occluded") return { occluded: false };
		if (SCREEN_ONLY.has(cmd)) throw new Error("This window is on the background desktop, which the user cannot see: it can only be worked with background actions (named controls, ui_action, typing into a picked field). To hand it to the user, close it there and open it again outside background mode.");
		const wait = timeoutMs ?? 15e3;
		return this.inner.call("desktop_call", {
			request: {
				cmd,
				...args
			},
			timeoutMs: wait
		}, wait + 2e3);
	}
	/** Ask every window on the background desktop to close (an app may still ask to save). */
	async closeAll() {
		if (!this.used) return 0;
		return this.inner.call("desktop_close", {}, 5e3).catch(() => 0);
	}
	onEvent(listener) {
		return this.inner.onEvent(listener);
	}
	dispose() {
		this.inner.dispose();
	}
};
//#endregion
//#region lib/types/index.js
/**
* @copylee/dsh-computer-use host bundle: Claude-style computer use for the
* Windows desktop — screenshots in, mouse and keyboard out, per-app grants
* through DSH approvals, and an orange "DeepSeek is using your computer"
* overlay that a physical Esc dismisses.
*/
function readPluginVersion() {
	for (const rel of ["../package.json", "../../package.json"]) try {
		const parsed = JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
		if (typeof parsed.version === "string" && parsed.version.trim() !== "") return parsed.version;
	} catch {}
	return "0.0.0";
}
const PLUGIN_VERSION = readPluginVersion();
/** Parse `/cu [on|off|toggle|status|reset|stop|revoke <app>]` arguments into an action. */
function parseCuCommand(rawInput) {
	const token = (rawInput.trim().split(/\s+/).filter(Boolean)[0] ?? "").toLowerCase();
	if (token === "" || token === "status") return "status";
	if (token === "on" || token === "enable" || token === "enabled" || token === "true" || token === "1") return "on";
	if (token === "off" || token === "disable" || token === "disabled" || token === "false" || token === "0") return "off";
	if (token === "toggle") return "toggle";
	if (token === "reset" || token === "default") return "reset";
	if (token === "stop" || token === "cancel" || token === "abort") return "stop";
	if (token === "revoke" || token === "ungrant") return "revoke";
	return "invalid";
}
/** Parse `/interactive [on|off|status]` (no argument turns it on). */
function parseInteractiveCommand(rawInput) {
	const token = (rawInput.trim().split(/ +/)[0] ?? "").toLowerCase();
	if (token === "" || token === "on" || token === "enable" || token === "start") return "on";
	if (token === "off" || token === "disable" || token === "stop") return "off";
	if (token === "status") return "status";
	return "invalid";
}
/** Extract the app name argument after `/cu revoke ...` (empty means all granted apps). */
function parseCuRevokeTarget(rawInput) {
	return rawInput.trim().replace(/^(revoke|ungrant)\s*/i, "").trim();
}
const name = "@copylee/dsh-computer-use";
const inject = ["tools", "attachments"];
const Config = z.object({
	harnessUrl: z.string().default("").volatile().i18n({
		"zh-CN": { $description: "DSH Web GUI 地址。留空时使用本地 Web 服务端口。反代或自定义域名请填写实际访问地址。" },
		"en-US": { $description: "DSH Web GUI URL. Leave blank to use the local Web server port. Set the actual URL when using a reverse proxy or custom domain." }
	}),
	accessMode: z.union([z.const("per-app").i18n({
		"zh-CN": { $description: "按应用授权（每个会话由你批准要操控的应用）" },
		"en-US": { $description: "Per app (approve the apps each session)" }
	}), z.const("allow-all").i18n({
		"zh-CN": { $description: "全部允许（不弹审批）" },
		"en-US": { $description: "Allow all apps (no approval)" }
	})]).default("per-app").volatile().i18n({
		"zh-CN": { $description: "授权方式。无论哪种，DeepSeek Harness 自身窗口和下方“禁止操控的应用”都不会被操作。" },
		"en-US": { $description: "Access mode. DeepSeek Harness itself and blocked apps are never controlled." }
	}),
	sessionMode: z.union([
		z.const("off").i18n({
			"zh-CN": { $description: "按会话开启（默认关闭，推荐）：在输入框左下角显示「电脑控制」开关" },
			"en-US": { $description: "Per session (default off, recommended): show the composer pill toggle" }
		}),
		z.const("on").i18n({
			"zh-CN": { $description: "新会话默认开启（保留输入框开关，可按会话关闭）" },
			"en-US": { $description: "Default on for new sessions (keep the composer pill toggle)" }
		}),
		z.const("always").i18n({
			"zh-CN": { $description: "总是开启（所有会话启用，隐藏输入框左下角开关）" },
			"en-US": { $description: "Always on for all sessions (hide the composer pill)" }
		})
	]).default("off").volatile().i18n({
		"zh-CN": { $description: "会话启用方式：控制新会话是否默认开启电脑控制，以及是否在输入框左下角显示「电脑控制」胶囊开关。" },
		"en-US": { $description: "Session activation mode: whether computer use defaults on and whether the composer pill is shown." }
	}),
	defaultSessionEnabled: z.boolean().default(false).volatile().i18n({
		"zh-CN": { $description: "（兼容旧配置）已被「会话启用方式」取代。" },
		"en-US": { $description: "(Legacy) Superseded by sessionMode." }
	}),
	overlay: z.boolean().default(true).volatile().i18n({
		"zh-CN": { $description: "控制时显示橙色光晕边框和顶部提示条（不会出现在截图里，按 Esc 可停止）" },
		"en-US": { $description: "Show the orange glow and status pill while controlling (hidden from screenshots; Esc stops)" }
	}),
	overlayLabel: z.string().default("DeepSeek Harness").volatile().i18n({
		"zh-CN": { $description: "提示条名称：“<名称> 正在操控你的电脑”" },
		"en-US": { $description: "Name in the pill: \"<name> 正在操控你的电脑\"" }
	}),
	minimizeHostWindow: z.boolean().volatile().deprecated(),
	hostWindow: z.union([
		z.const("pet").i18n({
			"zh-CN": { $description: "最小化，改用右下角迷你进度卡片（思考与操作时间线）" },
			"en-US": { $description: "Minimize it and show a mini progress card (reasoning and action timeline)" }
		}),
		z.const("card").i18n({
			"zh-CN": { $description: "缩成右下角置顶悬浮卡片" },
			"en-US": { $description: "Shrink to an always-on-top card" }
		}),
		z.const("minimize").i18n({
			"zh-CN": { $description: "最小化" },
			"en-US": { $description: "Minimize" }
		}),
		z.const("keep").i18n({
			"zh-CN": { $description: "保持不变" },
			"en-US": { $description: "Leave it as is" }
		})
	]).volatile().i18n({
		"zh-CN": { $description: "操控期间 DeepSeek Harness 窗口怎么摆放（结束后自动恢复原尺寸和位置）" },
		"en-US": { $description: "What to do with the DeepSeek Harness window while controlling (restored afterwards)" }
	}),
	petStyle: z.union([
		z.const("bar").i18n({
			"zh-CN": { $description: "顶部胶囊（图标 + 一行滚动思考 + 最近两步，推荐）" },
			"en-US": { $description: "Top bar (icon, one scrolling line of reasoning, the last two steps; recommended)" }
		}),
		z.const("card").i18n({
			"zh-CN": { $description: "标准卡片（单行思考 + 操作进度）" },
			"en-US": { $description: "Standard card (one-line thinking + action breadcrumb)" }
		}),
		z.const("compact").i18n({
			"zh-CN": { $description: "紧凑小卡片（最省视野，单行当前操作）" },
			"en-US": { $description: "Compact card (minimal footprint, current action line only)" }
		}),
		z.const("detailed").i18n({
			"zh-CN": { $description: "详情大卡片（双行思考 + 最近 3 步时间线）" },
			"en-US": { $description: "Detailed card (two-line thinking + recent 3-step timeline)" }
		})
	]).volatile().i18n({
		"zh-CN": { $description: "迷你进度卡片样式（留空时按旧的 petSize 迁移：原默认的标准卡片换成顶部胶囊）" },
		"en-US": { $description: "Style of the mini progress card" }
	}),
	petSize: z.union([
		z.const("bar").i18n({
			"zh-CN": { $description: "顶部胶囊" },
			"en-US": { $description: "Top bar" }
		}),
		z.const("compact").i18n({
			"zh-CN": { $description: "紧凑小卡片（最省视野，单行当前操作）" },
			"en-US": { $description: "Compact (minimal footprint, current action line only)" }
		}),
		z.const("standard").i18n({
			"zh-CN": { $description: "标准卡片（单行思考 + 操作进度）" },
			"en-US": { $description: "Standard card (one-line thinking + action breadcrumb)" }
		}),
		z.const("detailed").i18n({
			"zh-CN": { $description: "详情大卡片（双行思考 + 最近 3 步时间线）" },
			"en-US": { $description: "Detailed (two-line thinking + recent 3-step timeline)" }
		})
	]).default("bar").volatile().i18n({
		"zh-CN": { $description: "（兼容旧配置）已被「迷你进度卡片样式」取代。" },
		"en-US": { $description: "(Legacy) Superseded by petStyle." }
	}),
	cardOpacity: z.natural().min(30).max(100).default(80).volatile().i18n({
		"zh-CN": { $description: "悬浮卡片不透明度（%）：调低可透过卡片看清下面的操作过程；鼠标停在卡片上时变为不透明" },
		"en-US": { $description: "Card opacity (%): lower lets you watch the work underneath; it turns opaque while the pointer rests on it" }
	}),
	typingMode: z.union([
		z.const("stream").i18n({
			"zh-CN": { $description: "流式：长文本按段落逐段粘贴，看得到一段段出现（推荐）" },
			"en-US": { $description: "Stream: paste long text paragraph by paragraph (recommended)" }
		}),
		z.const("type").i18n({
			"zh-CN": { $description: "逐字输入：像人打字，慢；Markdown 编辑器里可能被自动格式化打乱" },
			"en-US": { $description: "Type key by key: like a person, slow; Markdown editors may auto-format it" }
		}),
		z.const("paste").i18n({
			"zh-CN": { $description: "一次粘贴：最快" },
			"en-US": { $description: "Paste at once: fastest" }
		})
	]).default("stream").volatile().i18n({
		"zh-CN": { $description: "文字输入方式" },
		"en-US": { $description: "How text is entered" }
	}),
	quickSteps: z.boolean().default(false).volatile().i18n({
		"zh-CN": { $description: "（Beta）操作电脑的那一轮用模型的最低思考强度（每步更快）；其余沿用会话的思考强度" },
		"en-US": { $description: "(Beta) Use the model's lowest reasoning effort for the requests in the middle of operating the computer (faster steps); other requests keep the session's effort" }
	}),
	autoScreenshot: z.boolean().default(true).volatile().i18n({
		"zh-CN": { $description: "每次操作后自动回传截图（省去一轮调用）" },
		"en-US": { $description: "Return a screenshot after every action (saves a round trip)" }
	}),
	autoScreenshotDetail: z.union([z.const("standard").i18n({
		"zh-CN": { $description: "标准（使用上方截图分辨率与质量）" },
		"en-US": { $description: "Standard (use the full screenshot limits below)" }
	}), z.const("compact").i18n({
		"zh-CN": { $description: "紧凑（自动降一档，省约 30%–40% 字节；显式 screenshot / zoom 仍保持标准清晰度）" },
		"en-US": { $description: "Compact (downscale auto-screenshots to save ~30-40% bytes; explicit screenshot/zoom keep full clarity)" }
	})]).default("standard").volatile().i18n({
		"zh-CN": { $description: "操作后自动回传截图的清晰度档位" },
		"en-US": { $description: "Detail tier for automatic post-action screenshots" }
	}),
	settleMs: z.natural().max(5e3).default(400).volatile().i18n({
		"zh-CN": { $description: "操作后至少等待的毫秒数；之后画面静止即截图（最多约 2.5 秒）" },
		"en-US": { $description: "Minimum wait after an action; then the screenshot is taken once the screen stops changing (up to ~2.5 s)" }
	}),
	maxLongEdge: z.natural().min(640).max(3840).default(1366).volatile().i18n({
		"zh-CN": { $description: "截图最长边像素（越大越清晰、越费 token）" },
		"en-US": { $description: "Screenshot long-edge limit in pixels" }
	}),
	maxPixels: z.natural().min(3e5).max(8e6).default(115e4).volatile().i18n({
		"zh-CN": { $description: "截图总像素上限" },
		"en-US": { $description: "Screenshot total pixel limit" }
	}),
	jpegQuality: z.natural().min(30).max(100).default(70).volatile().i18n({
		"zh-CN": { $description: "截图 JPEG 质量" },
		"en-US": { $description: "Screenshot JPEG quality" }
	}),
	keepScreenshots: z.natural().min(0).max(20).default(2).volatile().i18n({
		"zh-CN": { $description: "对话里保留几张截图给模型看（含最新一张）。更早的截图换成一行文字占位，不再随每次请求重发，几分钟后从磁盘删除。0 = 全部保留（旧行为）" },
		"en-US": { $description: "Screenshots kept as images in a conversation (including the latest). Older ones become a one-line text placeholder, are no longer resent with every request, and are deleted from disk a few minutes later. 0 keeps all (old behaviour)" }
	}),
	pauseOnUserInput: z.boolean().default(true).volatile().i18n({
		"zh-CN": { $description: "检测到你在操作时让出控制：你用键盘打字或点击鼠标/滚轮时暂停、停手后继续；你切换或打开了新窗口时，AI 重新看屏幕再决定（纯鼠标移动不会触发）" },
		"en-US": { $description: "Yield to you: pause while you type or click/scroll physically, and re-check the screen when you switch windows (pure mouse movement is ignored)" }
	}),
	reportUserActions: z.boolean().default(true).volatile().i18n({
		"zh-CN": { $description: "将你接管期间的脱敏操作摘要（点击了哪个窗口的哪个控件与坐标、滚动或按键输入，绝不记录输入明文与密码）反馈给模型，帮助它理解你的意图" },
		"en-US": { $description: "Report sanitized summaries of your physical clicks/scrolls/typing (window, control name & screenshot coords; never typed text or passwords) back to the model so it understands your intent" }
	}),
	userIdleMs: z.natural().min(300).max(1e4).default(1500).volatile().i18n({
		"zh-CN": { $description: "键盘停止多少毫秒后恢复操作" },
		"en-US": { $description: "Milliseconds of keyboard quiet before resuming" }
	}),
	nativeHelper: z.boolean().default(true).volatile().i18n({
		"zh-CN": { $description: "截图、显示器与窗口查询、无浮层时的输入改由 DeepSeek Harness 自带的 koffi 在进程内完成（更快，也不受智能应用控制拦截）；关闭则全部交给 C# 辅助程序" },
		"en-US": { $description: "Take screenshots, display and window queries, and input while no overlay is shown in-process through the koffi that DeepSeek Harness ships (faster, and not blocked by Smart App Control); off sends everything to the C# helper" }
	}),
	uiaPointClick: z.boolean().default(false).volatile().i18n({
		"zh-CN": { $description: "坐标点击先尝试后台 UIA 语义触发（默认关闭：按截图坐标真实点击更可靠，部分 Electron/Qt 应用里 UIA 触发会变慢或无效）" },
		"en-US": { $description: "Try a background UIA semantic click at the coordinate before the physical click (off by default: physical clicks at screenshot coordinates are more reliable; UIA is slow or a no-op in some Electron/Qt apps)" }
	}),
	restorePointer: z.boolean().default(false).volatile().i18n({
		"zh-CN": { $description: "物理点击完成后立即将真实鼠标还原到原来的位置" },
		"en-US": { $description: "Restore the physical mouse pointer to its previous position right after a physical click" }
	}),
	protectPasswords: z.boolean().default(true).volatile().i18n({
		"zh-CN": { $description: "密码框硬保护：自动脱敏 UIA/Win32 密码框内容并拒绝向密码框自动输入文本" },
		"en-US": { $description: "Protect password fields (IsPassword / ES_PASSWORD): mask values and refuse automated typing" }
	}),
	windowChangeGuard: z.boolean().default(true).volatile().i18n({
		"zh-CN": { $description: "窗口位移或被新弹窗遮挡时阻止盲点坐标并提示模型先重新看屏" },
		"en-US": { $description: "Guard coordinate clicks when the foreground window moved/resized or is occluded since the last screenshot" }
	}),
	workMode: z.union([
		z.const("collab").i18n({
			"zh-CN": { $description: "协作：每一步都让你看得见、能插手；需要你时停下来等你" },
			"en-US": { $description: "Collaborative: every step is visible and the agent hands steps to you" }
		}),
		z.const("efficient").i18n({
			"zh-CN": { $description: "效率（默认）：自动挑最快的方式，必要时直接用鼠标键盘" },
			"en-US": { $description: "Efficient (default): pick the fastest route, using the mouse and keyboard when needed" }
		}),
		z.const("quiet").i18n({
			"zh-CN": { $description: "静默：优先在后台操作不抢焦点，实在不行才短暂借用鼠标键盘并还原" },
			"en-US": { $description: "Quiet: act in the background first; borrow the mouse and keyboard briefly only when there is no other way" }
		}),
		z.const("background").i18n({
			"zh-CN": { $description: "后台：绝不抢焦点；做不到时在 DSH 里请你批准本轮切换到协作" },
			"en-US": { $description: "Background: never take the foreground; ask in DSH to switch this turn to collaborative when it cannot be done otherwise" }
		})
	]).default("efficient").volatile().i18n({
		"zh-CN": { $description: "工作模式：AI 操作电脑时对你的打扰程度" },
		"en-US": { $description: "Work mode: how much the agent may use your foreground, mouse and keyboard" }
	}),
	browserLane: z.union([
		z.const("auto").i18n({
			"zh-CN": { $description: "自动：连上浏览器扩展时用你的浏览器，否则用 AI 自己的浏览器" },
			"en-US": { $description: "Auto: your browser when the extension is connected, else the agent browser" }
		}),
		z.const("agent").i18n({
			"zh-CN": { $description: "AI 自己的浏览器（独立资料，屏幕外运行）" },
			"en-US": { $description: "The agent browser (own profile, off screen)" }
		}),
		z.const("extension").i18n({
			"zh-CN": { $description: "你的浏览器（需安装扩展，后台标签页，带你的登录状态）" },
			"en-US": { $description: "Your browser (extension; background tabs with your logins)" }
		}),
		z.const("off").i18n({
			"zh-CN": { $description: "关闭后台浏览器" },
			"en-US": { $description: "Off" }
		})
	]).default("off").volatile().i18n({
		"zh-CN": { $description: "后台网页：AI 在后台标签页里浏览网页，不占用你的屏幕、鼠标和键盘" },
		"en-US": { $description: "Background web pages: the agent browses in background tabs without your screen, mouse or keyboard" }
	}),
	agentBrowser: z.union([
		z.const("auto").i18n({
			"zh-CN": { $description: "自动（优先 Chrome，其次 Edge）" },
			"en-US": { $description: "Auto (Chrome, else Edge)" }
		}),
		z.const("chrome").i18n({
			"zh-CN": { $description: "Chrome" },
			"en-US": { $description: "Chrome" }
		}),
		z.const("edge").i18n({
			"zh-CN": { $description: "Edge" },
			"en-US": { $description: "Edge" }
		})
	]).default("auto").volatile().i18n({
		"zh-CN": { $description: "AI 自己的浏览器用哪个内核" },
		"en-US": { $description: "Which browser the agent browser runs" }
	}),
	handOff: z.boolean().default(true).volatile().i18n({
		"zh-CN": { $description: "允许 AI 暂停等你在屏幕上操作：圈出密码框等你输入、标出候选项等你点选，你点 ▶ 继续后它再接着做。用远程控制、不在电脑前时关闭：AI 只圈出位置提示，改在对话里问你" },
		"en-US": { $description: "Let the agent pause and wait for you to act on screen (circle a password field for you to fill, mark options for you to pick) until you press continue. Turn off when you drive DSH remotely and cannot click on this screen: the agent then only points and asks in chat" }
	}),
	cdpEnabled: z.boolean().default(false).volatile().i18n({
		"zh-CN": { $description: "启用可选本机 Chromium CDP 浏览器快车道（仅连接 127.0.0.1 调试端口且严格按当前标签标题匹配，匹配失败自动回退 UIA/OCR）" },
		"en-US": { $description: "Enable optional local Chromium CDP fast-lane (loopback-only with strict active-tab matching; falls back to UIA/OCR on mismatch)" }
	}),
	cdpPort: z.natural().max(65535).default(0).volatile().i18n({
		"zh-CN": { $description: "可选 Chromium 远程调试端口（0 为默认 9222），仅在启用 CDP 开关或显式设置非 0 端口时生效" },
		"en-US": { $description: "Optional local Chromium CDP debugging port (0 uses 9222 when CDP is enabled)" }
	}),
	blockedApps: z.array(z.string()).default([]).volatile().i18n({
		"zh-CN": { $description: "禁止操控的应用（名称或 exe，如 “alipay”）。常见密码管理器默认已禁止。" },
		"en-US": { $description: "Apps that may never be controlled (names or exe). Common password managers are always blocked." }
	})
});
function isAgentLike(value) {
	return value !== null && typeof value === "object" && typeof value.session?.id === "string";
}
function apply(ctx, config = {}) {
	if (process.platform !== "win32") {
		ctx.logger.warn("dsh-computer-use only supports Windows; no tools registered.");
		return;
	}
	const settings = () => {
		const resolved = resolveConfig(config);
		const port = ctx.get("webServer")?.port;
		if (!resolved.harnessUrl && port) resolved.harnessUrl = `http://127.0.0.1:${port}`;
		return resolved;
	};
	const log = (message) => ctx.logger.info(message);
	const helper = new NativeHelper(new HelperClient((message) => ctx.logger.warn(message)), (message) => ctx.logger.warn(message), () => settings().nativeHelper);
	const access = new AccessControl();
	const iconPath = helperAssetPath("deepseek-white.png");
	const overlay = new OverlayController(helper, settings, log, iconPath);
	const desktop = new DesktopRouter(helper);
	const elevated = new ElevatedHelperClient(helper, (message) => ctx.logger.warn(message));
	const backendStats = new BackendStatsStore(join(process.env.DSH_HOME ?? join(homedir(), ".dsh"), "computer-use-backend-stats.json"));
	const computer = new Computer(desktop, access, overlay, settings, void 0, elevated, backendStats);
	overlay.onRelease = () => computer.releaseHeld();
	ctx.effect(() => () => {
		backendStats.dispose();
		elevated.dispose();
		desktop.closeAll().finally(() => overlay.end()).finally(() => helper.dispose());
	}, "computer-use: helper");
	const visionCache = /* @__PURE__ */ new Map();
	const supportsVision = (agent, signal) => {
		const route = agent?.session.requestHeader?.()?.config ?? agent?.options;
		const provider = route?.provider;
		const model = route?.model;
		const llm = ctx.get("llm");
		if (!provider || !model || typeof llm?.resolveModelInfo !== "function") return Promise.resolve(true);
		const key = `${provider}\u0000${model}`;
		let cached = visionCache.get(key);
		if (!cached) {
			cached = llm.resolveModelInfo(provider, model, signal).then((info) => info.inputModalities === void 0 || info.inputModalities.includes("image")).catch(() => {
				visionCache.delete(key);
				return true;
			});
			visionCache.set(key, cached);
		}
		return cached;
	};
	const attachments = () => ctx.attachments;
	/** "never" comes from the full-access / auto presets: the user opted out of approval prompts. */
	const approvalPolicy = (agent) => {
		const approval = ctx.get("approval");
		try {
			return approval?.effectivePolicy?.(agent.session);
		} catch {
			return;
		}
	};
	const screenshots = new ScreenshotCache(void 0, void 0, log);
	ctx.effect(() => {
		const sweep = () => {
			screenshots.clean().catch((error) => log(`screenshot cleanup skipped: ${String(error)}`));
		};
		const first = setTimeout(sweep, 12e4);
		const every = setInterval(sweep, 432e5);
		first.unref();
		every.unref();
		return () => {
			clearTimeout(first);
			clearInterval(every);
			screenshots.dispose();
		};
	}, "computer-use: screenshot cleanup");
	const skills = new SkillStore(helperAssetPath("skills"));
	const macros = new MacroStore();
	const hasOfficePlugin = () => {
		const reg = ctx.tools;
		if (typeof reg.get === "function") return Boolean(reg.get("office_open") || reg.get("office_edit"));
		if (typeof reg.list === "function") return reg.list().some((t) => t.name === "office_open" || t.name === "office_edit");
		return false;
	};
	const agentBrowser = new AgentBrowser(() => settings().agentBrowser, log);
	ctx.effect(() => () => {
		agentBrowser.stop();
	}, "computer-use: agent browser");
	const extensionBridge = new ExtensionBridge(log);
	ctx.effect(() => {
		if (settings().browserLane !== "off") {
			extensionBridge.start();
			refreshExtensionInstall().catch((error) => log(`browser extension refresh: ${error instanceof Error ? error.message : String(error)}`));
		}
		return () => extensionBridge.dispose();
	}, "computer-use: browser extension bridge");
	const browser = new BrowserLanes({
		settings: () => settings(),
		agent: agentBrowser,
		extension: extensionBridge,
		log,
		async keepForeground(work, browserPid) {
			const before = await computer.foreground().catch(() => void 0);
			const result = await work();
			const pid = browserPid();
			for (let i = 0; i < 10 && before && pid; i++) {
				const now = await computer.foreground().catch(() => void 0);
				if (now && now.hwnd !== before.hwnd && (now.pid === pid || now.exe.toLowerCase() === "chrome.exe" || now.exe.toLowerCase() === "msedge.exe")) {
					await computer.focus(before).catch(() => void 0);
					break;
				}
				await new Promise((resolve) => setTimeout(resolve, 150));
			}
			return result;
		},
		async focusPid(pid) {
			const win = (await computer.windows().catch(() => [])).find((w) => w.pid === pid && !isHostWindow(w) && w.width > 200);
			if (win) await computer.focus(win).catch(() => void 0);
		}
	});
	extensionBridge.onConnect(() => {
		browser.wire("extension").catch(() => void 0);
	});
	const tools = createTools({
		computer,
		skills,
		macros,
		hasOfficePlugin,
		browser,
		async saveImage(shot, fileName) {
			const ref = await attachments().saveImage({
				data: shot.data,
				mediaType: "image/jpeg",
				name: fileName
			});
			screenshots.record(String(ref.attachmentId));
			return ref;
		},
		async context(raw) {
			const exec = raw;
			return {
				session: exec.agent?.session.id ?? "default",
				agent: exec.agent,
				signal: exec.signal,
				vision: await supportsVision(exec.agent, exec.signal),
				autoApprove: exec.agent !== void 0 && approvalPolicy(exec.agent) === "never"
			};
		}
	});
	for (const tool of tools) ctx.effect(() => ctx.tools.register(tool), `computer-use: tool ${tool.name}`);
	const OWN_TOOLS = new Set(tools.map((tool) => tool.name));
	const ownToolNames = [...OWN_TOOLS];
	const diagnostics = new DiagnosticsLog();
	ctx.on("tools/execute", async (exec, next) => {
		if (!OWN_TOOLS.has(exec.name)) return next();
		const started = Date.now();
		const action = summarizeToolAction(exec.name, exec.arguments);
		const result = await next();
		diagnostics.record({
			tool: exec.name,
			...action ? { action } : {},
			durationMs: Date.now() - started,
			ok: !result.isError,
			...result.isError ? { error: result.error?.message ?? "tool error" } : {}
		});
		return result;
	});
	const sessionGate = new SessionGate(void 0, log);
	/** Sessions in collaboration mode (/interactive): the prompt asks for on-screen confirmation. */
	const interactiveSessions = /* @__PURE__ */ new Set();
	const agentsRegistry = () => ctx.get("agents");
	const restricted = /* @__PURE__ */ new Map();
	const isSessionEnabled = (agent) => {
		const s = settings();
		return sessionGate.isEnabled(agent.session.id, {
			defaultEnabled: s.defaultSessionEnabled,
			alwaysOn: s.sessionMode === "always",
			parentIds: parentSessionChain(agent, agentsRegistry())
		});
	};
	const syncAgent = (agent) => {
		const enabled = isSessionEnabled(agent);
		const active = restricted.get(agent);
		if (enabled) {
			if (active) {
				restricted.delete(agent);
				try {
					active();
				} catch {}
			}
			return;
		}
		if (active) return;
		const restrict = agent.ctx?.tools?.restrict;
		if (typeof restrict !== "function") return;
		try {
			const dispose = restrict.call(agent.ctx.tools, { deny: ownToolNames });
			restricted.set(agent, dispose);
		} catch (error) {
			log(`session toggle restrict skipped for ${agent.session.id}: ${String(error)}`);
		}
	};
	const syncAllAgents = () => {
		const list = agentsRegistry()?.list?.();
		if (!list) return;
		for (const agent of list) syncAgent(agent);
	};
	const parentIdsFor = (sessionId) => {
		const registry = agentsRegistry();
		const agent = registry?.get?.(sessionId);
		return agent ? parentSessionChain(agent, registry) : [];
	};
	ctx.effect(() => ctx.tools.guard((exec) => {
		if (!OWN_TOOLS.has(exec.name)) return void 0;
		const agent = exec.agent;
		if (!agent || isSessionEnabled(agent)) return void 0;
		return "Computer use is disabled for this session. Ask the user to enable the \"电脑控制\" (Computer use) toggle in the chat composer.";
	}), "computer-use: session guard");
	ctx.effect(() => {
		syncAllAgents();
		return () => {
			for (const dispose of restricted.values()) try {
				dispose();
			} catch {}
			restricted.clear();
		};
	}, "computer-use: session restrictions");
	ctx.on("agent/created", ({ agent }) => {
		syncAgent(agent);
	});
	ctx.on("agent/pre-step", ({ agent }, next) => {
		syncAgent(agent);
		const keep = settings().keepScreenshots;
		if (keep > 0) {
			if (offloadOldScreenshots(agent.session, keep, log).length > 0) screenshots.cleanSoon();
		}
		return next();
	});
	ctx.on("loader/volatile-update", (() => syncAllAgents()));
	ctx.on("tools/pre-execute", async (exec, next) => {
		if (exec.name !== "request_access") return next();
		const agent = exec.agent;
		const args = exec.arguments ?? {};
		if (args.foreground === true && settings().workMode === "background") {
			const approval = ctx.get("approval");
			if (agent && approval?.effectivePolicy?.(agent.session) === "never") return next();
			const why = String(args.reason ?? "").slice(0, 200);
			return {
				kind: "ask",
				reason: "Use the mouse, keyboard and foreground window for the rest of this turn (background mode could not do the step)",
				displayReason: {
					en: `Background mode could not finish this step. Let DeepSeek use your mouse and keyboard for the rest of this turn (collaborative mode)?${why ? ` (${why})` : ""}`,
					"zh-CN": `后台模式完成不了这一步。允许 DeepSeek 本轮借用你的鼠标键盘（切换到协作模式）？${why ? `（${why}）` : ""}`
				}
			};
		}
		if (settings().accessMode !== "per-app") return next();
		const names = (exec.arguments?.apps ?? []).map(String).filter((app) => app.trim() !== "" && !normalizeApp(app).includes("deepseek harness"));
		const session = agent?.session.id ?? "default";
		const missing = access.missing(session, names);
		if (missing.length === 0) return next();
		const approval = ctx.get("approval");
		if (agent && approval?.effectivePolicy?.(agent.session) === "never") return next();
		const reason = String(exec.arguments?.reason ?? "").slice(0, 200);
		return {
			kind: "ask",
			reason: `Control these apps with mouse and keyboard: ${missing.join(", ")}`,
			displayReason: {
				en: `Let DeepSeek control ${missing.join(", ")} on this computer for this session?${reason ? ` (${reason})` : ""}`,
				"zh-CN": `允许 DeepSeek 在本次会话中操控：${missing.join("、")}？${reason ? `（${reason}）` : ""}`
			}
		};
	});
	ctx.inject(["llm"], (llmCtx) => {
		const lowest = /* @__PURE__ */ new Map();
		const lowestFor = (provider, model) => {
			const key = `${provider}\u0000${model}`;
			let cached = lowest.get(key);
			if (!cached) {
				const llm = llmCtx.llm;
				cached = typeof llm.resolveModelInfo === "function" ? llm.resolveModelInfo(provider, model).then((info) => lowestEffort(info.reasoning?.efforts)).catch(() => {
					lowest.delete(key);
				}) : Promise.resolve(void 0);
				lowest.set(key, cached);
			}
			return cached;
		};
		const lowered = /* @__PURE__ */ new WeakSet();
		llmCtx.effect(() => llmCtx.on("llm/stream", ((options, next) => {
			if (!settings().quickSteps || !options.provider || !options.model || !Array.isArray(options.messages) || !isOperating(options.messages, OWN_TOOLS)) return next();
			if (lowered.has(options)) return next();
			const { provider, model } = options;
			return (async function* () {
				const effort = await lowestFor(provider, model);
				if (effort === void 0 || options.reasoningEffort === effort) {
					yield* next();
					return;
				}
				const copy = Object.freeze({
					...options,
					reasoningEffort: effort
				});
				lowered.add(copy);
				const llm = llmCtx.llm;
				yield* retryMalformed(() => llm.stream(copy));
			})();
		}), { global: true }), "computer-use: quick steps");
	});
	ctx.on("agent/assistant-stream", ({ agent, frame }) => {
		overlay.stream(agent, frame);
	});
	ctx.on("tools/pre-execute", async (exec, next) => {
		if (!OWN_TOOLS.has(exec.name)) {
			const args = exec.arguments ?? {};
			const detail = [
				args.command,
				args.description,
				args.query,
				args.path,
				args.url
			].find((value) => typeof value === "string");
			overlay.toolStarted(exec.agent, exec.name, (detail ?? "").split("\n")[0].slice(0, 120));
			return next();
		}
		try {
			return await next();
		} finally {
			overlay.awaitingModel(exec.agent);
		}
	});
	overlay.onMessage = (agent, text) => {
		const steer = agent.steer;
		if (typeof steer !== "function") {
			log("progress card: this agent cannot take steering");
			return;
		}
		steer.call(agent, Object.freeze({
			id: randomUUID(),
			role: "user",
			content: [{
				type: "text",
				text
			}],
			source: { kind: "user" }
		}));
	};
	overlay.onSketch = (agent, sketch) => {
		const steer = agent.steer;
		if (typeof steer !== "function") {
			log("sketch: this agent cannot take steering");
			return;
		}
		return (async () => {
			const vision = await supportsVision(agent, new AbortController().signal).catch(() => true);
			if ((sketch.noGo ?? []).length > 0) await computer.bindNoGo().catch((error) => log(`no-go: ${String(error)}`));
			const content = await sketchContent({
				sketchView: (strokes, noGo) => computer.sketchView(strokes, noGo),
				saveImage: async (shot) => {
					const ref = await attachments().saveImage({
						data: shot.data,
						mediaType: "image/jpeg",
						name: "sketch.jpg"
					});
					screenshots.record(String(ref.attachmentId));
					return ref;
				},
				log
			}, sketch, vision);
			steer.call(agent, Object.freeze({
				id: randomUUID(),
				role: "user",
				content,
				source: { kind: "user" }
			}));
		})().catch((error) => log(`sketch: ${String(error)}`));
	};
	overlay.onDemo = (agent, actions) => {
		const steer = agent.steer;
		if (typeof steer !== "function") {
			log("demo: this agent cannot take steering");
			return;
		}
		return (async () => {
			const vision = await supportsVision(agent, new AbortController().signal).catch(() => true);
			const lines = await computer.userActionLines(actions);
			let image;
			let size;
			if (vision) try {
				const shot = await computer.screenshot();
				size = {
					width: shot.width,
					height: shot.height
				};
				const ref = await attachments().saveImage({
					data: shot.data,
					mediaType: "image/jpeg",
					name: "demo.jpg"
				});
				screenshots.record(String(ref.attachmentId));
				image = ref;
			} catch (error) {
				log(`demo: screenshot failed, sending the steps only: ${String(error)}`);
			}
			const content = [{
				type: "text",
				text: demoMessage(lines, image !== void 0, size)
			}];
			if (image !== void 0) content.push({
				type: "image",
				attachment: image
			});
			steer.call(agent, Object.freeze({
				id: randomUUID(),
				role: "user",
				content,
				source: { kind: "user" }
			}));
		})().catch((error) => log(`demo: ${String(error)}`));
	};
	ctx.on("agent/status", ({ agent, status }) => {
		const target = agent;
		if (status === "running") {
			const holder = computer.lease.current();
			if (!holder || holder.session === target.session.id) computer.resetLook();
		}
		if (status === "idle") {
			computer.endTurn(target.session.id);
			overlay.forgetWorkTab(agent);
			overlay.clearControlStopped(agent);
			computer.lease.release(target.session.id);
		}
		if (status === "idle" && computer.clipboardAgent === agent) {
			computer.clipboardAgent = void 0;
			helper.call("clipboard_restore").catch(() => {});
		}
		if (status === "idle" && overlay.controller === agent) overlay.end(agent);
	});
	ctx.on("agent/disposed", ({ agent }) => {
		const target = agent;
		const dispose = restricted.get(target);
		if (dispose) {
			restricted.delete(target);
			try {
				dispose();
			} catch {}
		}
		overlay.forgetWorkTab(agent);
		overlay.clearControlStopped(agent);
		computer.lease.release(target.session.id);
		computer.uiDiff.clearSession(target.session.id);
		access.forget(target.session.id);
		if (overlay.controller === agent) overlay.end();
	});
	ctx.inject(["webServer"], (webCtx) => {
		const route = (path, handler) => {
			const safe = async (req, res) => {
				try {
					await handler(req, res);
				} catch (error) {
					if (res.headersSent) {
						res.destroy();
						return;
					}
					res.writeHead(500, {
						"content-type": "application/json",
						"cache-control": "no-store"
					});
					res.end(JSON.stringify({
						ok: false,
						error: error instanceof Error ? error.message : String(error)
					}));
				}
			};
			webCtx.effect(() => webCtx.webServer.register({
				kind: "exact",
				path,
				handler: safe
			}), `computer-use: ${path}`);
		};
		route(STATUS_ROUTE, statusRoute(helper, settings, overlay, PLUGIN_VERSION));
		route(PREVIEW_ROUTE, previewRoute(helper, settings, overlay, iconPath));
		route(SCREENSHOTS_ROUTE, screenshotsRoute(screenshots));
		route(SCREENSHOTS_CLEAN_ROUTE, screenshotsCleanRoute(screenshots));
		route(SKILLS_ROUTE, skillsRoute(skills));
		route(SESSION_ROUTE, sessionRoute(sessionGate, settings, parentIdsFor, syncAllAgents));
		route(DIAGNOSTICS_ROUTE, diagnosticsRoute(helper, settings, diagnostics, PLUGIN_VERSION, () => computer.timingSummary(), () => computer.backendStats.summary()));
		route(UPDATE_ROUTE, updateRoute(PLUGIN_VERSION));
		route(WINDOWS_ROUTE, windowsRoute(helper));
		route(EXTENSION_ROUTE, extensionRoute(extensionBridge, () => settings().agentBrowser));
	});
	ctx.inject(["commands"], (cmdCtx) => {
		const commands = cmdCtx.commands;
		if (typeof commands?.register !== "function") return;
		cmdCtx.effect(() => commands.register({
			name: "cu",
			description: "控制当前会话的电脑操控：/cu [on|off|toggle|status|reset|stop|revoke <应用>]",
			handler: (invocation) => {
				const agent = invocation.agent;
				const sessionId = agent?.session?.id ?? agent?.session?.header?.id;
				const action = parseCuCommand(invocation.rawInput ?? "");
				if (action === "invalid") return {
					kind: "error",
					text: "用法：/cu [on | off | toggle | status | reset | stop | revoke <应用或all>]"
				};
				if (action === "stop") {
					const active = overlay.controller;
					if (active) {
						try {
							active.cancel({ kind: "user" });
						} catch {}
						overlay.end(active).catch(() => {});
						return {
							kind: "success",
							text: "已立即中断当前电脑操控并恢复窗口。"
						};
					}
					overlay.end().catch(() => {});
					return {
						kind: "success",
						text: "当前没有正在执行的电脑操控任务。"
					};
				}
				if (!sessionId) return {
					kind: "error",
					text: "无法识别当前会话 ID。"
				};
				if (action === "revoke") {
					const target = parseCuRevokeTarget(invocation.rawInput ?? "");
					const removed = access.revoke(sessionId, target || "all");
					if (removed.length === 0) return {
						kind: "success",
						text: target ? `本会话未找到与「${target}」匹配的应用授权。` : "本会话当前没有任何已授权的应用。"
					};
					return {
						kind: "success",
						text: `已撤销本会话的应用授权：${removed.join("、")}。`
					};
				}
				const parents = parentIdsFor(sessionId);
				const s = settings();
				const alwaysOn = s.sessionMode === "always";
				if (action === "status") {
					if (alwaysOn) return {
						kind: "success",
						text: "电脑控制当前状态：总是开启（在设置页已设为「总是开启」，所有会话均自动启用且隐藏输入框开关）。"
					};
					const st = sessionGate.status(sessionId, {
						defaultEnabled: s.defaultSessionEnabled,
						alwaysOn: false,
						parentIds: parents
					});
					const source = st.explicit ? "本会话已单独设置" : st.inherited ? "继承自父会话" : "沿用默认设置";
					return {
						kind: "success",
						text: `电脑控制当前状态：${st.enabled ? "已开启" : "已关闭"}（${source}）。使用 /cu on 或 /cu off 切换。`
					};
				}
				if (alwaysOn) return {
					kind: "success",
					text: "当前在设置页已设为「总是开启」，所有会话均保持开启。如需按会话开关，请在「设置 → 电脑控制 → 会话启用方式」里切换为按会话模式。"
				};
				if (action === "reset") {
					sessionGate.clear(sessionId);
					syncAllAgents();
					return {
						kind: "success",
						text: `已恢复当前会话的默认状态：${sessionGate.status(sessionId, {
							defaultEnabled: s.defaultSessionEnabled,
							alwaysOn: false,
							parentIds: parents
						}).enabled ? "已开启" : "已关闭"}。`
					};
				}
				const current = sessionGate.isEnabled(sessionId, {
					defaultEnabled: s.defaultSessionEnabled,
					alwaysOn: false,
					parentIds: parents
				});
				const nextEnabled = action === "toggle" ? !current : action === "on";
				sessionGate.set(sessionId, nextEnabled);
				syncAllAgents();
				return {
					kind: "success",
					text: `当前会话已${nextEnabled ? "开启" : "关闭"}电脑控制（立即生效，子代理将自动继承）。`
				};
			}
		}), "computer-use: /cu command");
		cmdCtx.effect(() => commands.register({
			name: "interactive",
			description: "协作模式：AI 拿不准时在屏幕上圈出候选让你点选，你也可以圈画、划禁区或示范：/interactive [on|off|status]",
			handler: (invocation) => {
				const agent = invocation.agent;
				const sessionId = agent?.session?.id ?? agent?.session?.header?.id;
				const action = parseInteractiveCommand(invocation.rawInput ?? "");
				if (action === "invalid") return {
					kind: "error",
					text: "用法：/interactive [on | off | status]"
				};
				if (!sessionId) return {
					kind: "error",
					text: "无法识别当前会话 ID。"
				};
				if (action === "status") return {
					kind: "success",
					text: `协作模式：${interactiveSessions.has(sessionId) ? "已开启" : "未开启"}。`
				};
				if (action === "off") {
					interactiveSessions.delete(sessionId);
					return {
						kind: "success",
						text: "已关闭协作模式（电脑控制保持原状，可用 /cu off 关闭）。"
					};
				}
				interactiveSessions.add(sessionId);
				if (settings().sessionMode !== "always") {
					sessionGate.set(sessionId, true);
					syncAllAgents();
				}
				return {
					kind: "success",
					text: `已开启协作模式，本会话的电脑控制也已打开：\n- AI 拿不准选哪个时，会在屏幕上圈出候选，你点一个就行；\n- 不可撤销的步骤会先圈出来等你确认；\n- 你随时可以在进度条上圈画、用「禁区笔」划出不许碰的区域，或在 ⋯ 里选「示范给 AI 看」。${settings().handOff === false ? "\n注意：设置里关闭了「需要你动手时暂停等待」，AI 会改为在聊天里问你。" : ""}`
				};
			}
		}), "computer-use: /interactive command");
	});
	ctx.inject(["systemPrompt"], (promptCtx) => {
		promptCtx.effect(() => promptCtx.systemPrompt.section({
			name: "computer-use:guide",
			order: 72,
			text: (assembleCtx) => {
				const c = assembleCtx;
				const agent = isAgentLike(c?.agent) ? c.agent : isAgentLike(c?.scope) ? c.scope : void 0;
				const s = settings();
				if (agent) {
					if (!isSessionEnabled(agent)) return "";
				} else if (!s.defaultSessionEnabled) return "";
				const sessionId = agent ? agent.session?.id : void 0;
				return promptText(s.accessMode, {
					hasOfficePlugin: hasOfficePlugin(),
					handOff: s.handOff !== false,
					interactive: sessionId !== void 0 && interactiveSessions.has(sessionId),
					workMode: s.workMode,
					browser: s.browserLane !== "off"
				});
			}
		}), "computer-use: prompt");
	});
}
//#endregion
export { Config, DEFAULTS, ENTRY_ID, apply, inject, name, parseCuCommand, parseCuRevokeTarget, parseInteractiveCommand, resolveConfig };
