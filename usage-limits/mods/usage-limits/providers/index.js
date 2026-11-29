import claude from "./claude.js";
import codex from "./codex.js";
import google from "./google.js";
import opencode from "./opencode.js";
import deepseek from "./deepseek.js";
import pi from "./pi.js";

// Order here is the order in the status bar and the settings popup.
export const PROVIDERS = [claude, codex, google, opencode, deepseek, pi];
