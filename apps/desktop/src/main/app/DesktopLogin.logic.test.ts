import assert from "node:assert/strict";
import { test } from "node:test";
import { autostartEntry, DEFAULT_DESKTOP_PREFS, HIDDEN_ARG, loginItemSettings, parseDesktopPrefs, parsePrefsFile, startsHidden } from "./DesktopPrefs.logic.ts";

// Starting at login, hidden in the tray (DesktopPrefs.ts and DesktopLifecycle.ts).

test("a new install opens at login, hidden", () => {
  assert.equal(DEFAULT_DESKTOP_PREFS.openAtLogin, true);
  assert.equal(DEFAULT_DESKTOP_PREFS.startHidden, true);
});

test("start hidden is read from the page, and defaults to on when it isn't there yet", () => {
  const page = { openAtLogin: false, keepRunning: true, summonShortcut: "Alt+Space", notch: true };
  assert.equal(parseDesktopPrefs({ ...page, startHidden: false })?.startHidden, false);
  assert.equal(parseDesktopPrefs(page)?.startHidden, true);
  // A choice made before is kept as it was.
  assert.equal(parseDesktopPrefs(page)?.openAtLogin, false);
  assert.equal(parseDesktopPrefs({ ...page, startHidden: "yes" })?.startHidden, true);
});

test("the kept file is read back, and a first run has none", () => {
  const prefs = { ...DEFAULT_DESKTOP_PREFS, openAtLogin: false, startHidden: false };
  assert.deepEqual(parsePrefsFile(JSON.stringify(prefs)), prefs);
  assert.equal(parsePrefsFile(null), null);
  assert.equal(parsePrefsFile("not json"), null);
  assert.equal(parsePrefsFile(JSON.stringify({ openAtLogin: true })), null);
});

test("the login item starts Windows hidden with an argument; a Mac has none; Linux uses a file", () => {
  assert.deepEqual(loginItemSettings({ openAtLogin: true, startHidden: true }, "win32"), { openAtLogin: true, args: [HIDDEN_ARG] });
  assert.deepEqual(loginItemSettings({ openAtLogin: true, startHidden: false }, "win32"), { openAtLogin: true, args: [] });
  assert.deepEqual(loginItemSettings({ openAtLogin: false, startHidden: true }, "win32"), { openAtLogin: false, args: [HIDDEN_ARG] });
  assert.deepEqual(loginItemSettings({ openAtLogin: true, startHidden: true }, "darwin"), { openAtLogin: true });
  assert.equal(loginItemSettings({ openAtLogin: true, startHidden: true }, "linux"), null);
});

test("the Linux autostart entry quotes the path and adds --hidden when chosen", () => {
  const entry = autostartEntry("/opt/Mates/mates", true);
  assert.match(entry, /^\[Desktop Entry\]\n/);
  assert.match(entry, /\nExec="\/opt\/Mates\/mates" --hidden\n/);
  assert.match(autostartEntry("/opt/Mates/mates", false), /\nExec="\/opt\/Mates\/mates"\n/);
  assert.match(autostartEntry('/home/a "b"/$x/Mates.AppImage', true), /\nExec="\/home\/a \\"b\\"\/\\\$x\/Mates.AppImage" --hidden\n/);
});

test("a launch is hidden with --hidden, or on a Mac opened at login with start hidden on", () => {
  const base = { argv: ["Mates.exe"], platform: "win32", openedAtLogin: false, startHidden: true };
  assert.equal(startsHidden(base), false);
  assert.equal(startsHidden({ ...base, argv: ["Mates.exe", HIDDEN_ARG] }), true);
  assert.equal(startsHidden({ ...base, argv: ["mates", HIDDEN_ARG], platform: "linux" }), true);
  assert.equal(startsHidden({ ...base, platform: "darwin", openedAtLogin: true }), true);
  assert.equal(startsHidden({ ...base, platform: "darwin", openedAtLogin: true, startHidden: false }), false);
  assert.equal(startsHidden({ ...base, platform: "darwin", openedAtLogin: false }), false);
  // Only a Mac reads "opened at login"; elsewhere the argument says it.
  assert.equal(startsHidden({ ...base, openedAtLogin: true }), false);
});
