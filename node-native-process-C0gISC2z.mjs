import { createHash, randomUUID } from "node:crypto";
import { access, link, lstat, mkdir, open, readdir, realpath, unlink, writeFile } from "node:fs/promises";
import { delimiter, extname, isAbsolute, join, relative, toNamespacedPath } from "node:path";
import { constants } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
// src/shared/plugin-contract.ts
var pluginRequests = {
	readPanel: "refra.panel.read",
	readConfiguration: "refra.configuration.read",
	saveConfiguration: "refra.configuration.save",
	readRuntime: "refra.runtime.read",
	listAvailableAgents: "refra.agents.available",
	listStatements: "refra.statements.list",
	readStatement: "refra.statement.read",
	readMeeting: "refra.meeting.read",
	readDecisionPackage: "refra.decision-package.read",
	listHistory: "refra.history.list",
	followupCapability: "refra.followup.capability",
	submitFollowup: "refra.followup.submit",
	listFollowups: "refra.followup.list",
	readFollowup: "refra.followup.read"
};
var panelChanged = "refra.panel.changed";
var discussionRoundRange = {
	min: 1,
	max: 10
};
var maxFollowupQuestion = 2e3;
// src/plugin/configuration.ts
function record(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value) ? value : void 0;
}
function identity(value) {
	const item = record(value);
	if (item && typeof item.hostId === "string" && item.hostId.trim() && typeof item.projectId === "string" && item.projectId.trim() && typeof item.workspaceId === "string" && item.workspaceId.trim()) return {
		hostId: item.hostId,
		projectId: item.projectId,
		workspaceId: item.workspaceId
	};
}
function validRevision(value) {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function isAgentId(value) {
	return typeof value === "string" && value.length > 0 && !/[\s\p{Cc}]/u.test(value);
}
function parseConfiguration(input, { requireRole = false } = {}) {
	const fields = [];
	const source = record(input);
	if (!source) return { fields: [{
		field: "configuration",
		code: "invalid",
		message: "配置必须是对象。"
	}] };
	const text = (value, field, label, max, required = false) => {
		if (typeof value !== "string") {
			fields.push({
				field,
				code: "invalid",
				message: `${label}必须是文本。`
			});
			return "";
		}
		if (required && !value.trim()) fields.push({
			field,
			code: "required",
			message: `请输入${label}。`
		});
		else if (value.length > max) fields.push({
			field,
			code: "too_long",
			message: `${label}不能超过 ${max} 个字符单位。`
		});
		return value;
	};
	const topic = text(source.topic, "topic", "议题", 512, true);
	const constraints = text(source.constraints, "constraints", "约束", 4096);
	const maxDiscussionRounds = source.maxDiscussionRounds;
	const validRoundLimit = typeof maxDiscussionRounds === "number" && Number.isInteger(maxDiscussionRounds) && maxDiscussionRounds >= discussionRoundRange.min && maxDiscussionRounds <= discussionRoundRange.max;
	if (maxDiscussionRounds !== void 0 && !validRoundLimit) fields.push({
		field: "maxDiscussionRounds",
		code: "invalid",
		message: "最多交叉讨论轮数须为 1 至 10 的整数。"
	});
	const seats = [];
	if (!Array.isArray(source.seats)) fields.push({
		field: "seats",
		code: "invalid",
		message: "席位必须是列表。"
	});
	else if (source.seats.length < 2) fields.push({
		field: "seats",
		code: "too_few",
		message: "至少配置两个席位。"
	});
	else if (source.seats.length > 12) fields.push({
		field: "seats",
		code: "too_many",
		message: "准备配置最多容纳 12 个席位。"
	});
	else {
		const ids = /* @__PURE__ */ new Set();
		for (const [index, item] of source.seats.entries()) {
			const seat = record(item);
			const field = `seats.${index}`;
			if (!seat) {
				fields.push({
					field,
					code: "invalid",
					message: "席位必须是对象。"
				});
				continue;
			}
			const { agent, seatId } = seat;
			const displayName = text(seat.displayName, `${field}.displayName`, "席位名称", 80, true);
			const role = text(seat.role, `${field}.role`, "角色说明", 1024, requireRole);
			if (typeof seatId !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(seatId)) {
				fields.push({
					field: `${field}.seatId`,
					code: "invalid",
					message: "席位标识须为 1–64 个字母、数字、短横线或下划线。"
				});
				continue;
			}
			if (ids.has(seatId)) fields.push({
				field: `${field}.seatId`,
				code: "duplicate",
				message: "席位标识不能重复。"
			});
			ids.add(seatId);
			if (!isAgentId(agent)) fields.push({
				field: `${field}.agent`,
				code: "invalid",
				message: "Agent 标识无效。"
			});
			else seats.push({
				seatId,
				displayName,
				agent,
				role
			});
		}
	}
	return fields.length ? { fields } : { configuration: {
		topic,
		constraints,
		seats,
		...validRoundLimit ? { maxDiscussionRounds } : {}
	} };
}
// src/plugin/local-paths.ts
/** Windows accepts drive/name case and either separator; symlink targets still differ. */
function samePath(left, right) {
	return process.platform === "win32" ? relative(left, right) === "" : left === right;
}
/** Only SQLite file paths need Win32's extended-length form; keep memory/temp names intact. */
function sqliteFilename(path) {
	return isAbsolute(path) ? toNamespacedPath(path) : path;
}
// src/plugin/host-protocol.ts
var commandLifetime = 3e4;
var maximumDeliveryBytes = 13089280;
var validId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
var hostToken = (value) => typeof value === "string" && /^[A-Za-z0-9_:-]{1,160}$/.test(value);
var deliveryPattern = /^[A-Za-z0-9_-]{1,64}\.[0-9a-f]{64}\.json$/;
function validRecoveryConfirmation(value) {
	return typeof value === "string" && !!value.trim() && value.length <= 1200 && !value.includes("\0");
}
function isMissing(error) {
	return error?.code === "ENOENT";
}
async function plainDirectory(path, create) {
	if (create) try {
		await mkdir(path, { mode: 448 });
	} catch (error) {
		if (error.code !== "EEXIST") throw error;
	}
	if (!(await lstat(path)).isDirectory() || !samePath(await realpath(path), path)) throw new Error(`不是已核验的协议目录：${path}`);
	return path;
}
async function regularDatabase(state) {
	const path = join(state, "meetings.sqlite");
	for (const filename of [
		path,
		`${path}-journal`,
		`${path}-wal`,
		`${path}-shm`
	]) try {
		if (!(await lstat(filename)).isFile()) throw new Error(`数据库文件不是普通文件：${filename}`);
	} catch (error) {
		if (!isMissing(error)) throw error;
	}
	return path;
}
function parseDiscussion(value) {
	const ref = record(value);
	if (validId(ref?.roundId) && validId(ref.candidateId) && validRevision(ref.candidateRevision) && ref.candidateRevision > 0) return {
		roundId: ref.roundId,
		candidateId: ref.candidateId,
		candidateRevision: ref.candidateRevision
	};
}
function parseCommand(value) {
	const item = record(value);
	const actor = record(item?.actor);
	const action = record(item?.action);
	const runtime = record(item?.runtime);
	if (!runtime || !validId(runtime.installationId) || !validId(runtime.profileId) || Object.keys(runtime).some((key) => !["installationId", "profileId"].includes(key))) return null;
	const discussion = parseDiscussion(action?.discussion);
	if (action?.discussion !== void 0 && !discussion) return null;
	if (action?.followup !== void 0 && (discussion || action.operation !== "dispatch" && action.operation !== "report")) return null;
	if (item?.protocolVersion !== 1 || !validId(item.commandId) || !validRevision(item.issuedAt) || !actor || !hostToken(actor.projectId) || !hostToken(actor.workspaceId) || typeof actor.root !== "string" || actor.root.length > 4096 || !isAbsolute(actor.root) || !hostToken(actor.handle) || !actor.handle.startsWith("term_") || !hostToken(actor.incarnationId) || (actor.runId === void 0 ? ![
		"status",
		"configuration",
		"prepare-create",
		"prepare-recover"
	].includes(String(action?.operation)) : !hostToken(actor.runId) || action?.operation === "prepare-recover")) return null;
	let command;
	switch (action?.operation) {
		case "bind":
		case "status":
		case "configuration":
			command = { operation: action.operation };
			break;
		case "create":
		case "prepare-create":
			if (!validRevision(action.configurationRevision) || !validId(action.requestId)) return null;
			command = {
				operation: action.operation,
				configurationRevision: action.configurationRevision,
				requestId: action.requestId
			};
			if (action.limits !== void 0) {
				const limits = record(action.limits);
				if (!validRevision(limits?.callLimit) || !validRevision(limits?.concurrencyLimit) || limits.concurrencyLimit < 1 || limits.callLimit < limits.concurrencyLimit) return null;
				command.limits = {
					callLimit: limits.callLimit,
					concurrencyLimit: limits.concurrencyLimit
				};
			}
			if (action.allowFollowups !== void 0) {
				if (action.allowFollowups !== true || !command.limits) return null;
				command.allowFollowups = true;
			}
			break;
		case "recover-host":
		case "prepare-recover": {
			const { meetingId, requestId, expectedOwner, expectedRun, confirmation } = action;
			if (!validId(meetingId) || !validId(requestId) || !hostToken(expectedOwner) || !expectedOwner.startsWith("term_") || !hostToken(expectedRun) || !expectedRun.startsWith("run_") || !validRecoveryConfirmation(confirmation)) return null;
			command = {
				operation: action.operation,
				meetingId,
				requestId,
				expectedOwner,
				expectedRun,
				confirmation
			};
			break;
		}
		case "open-discussion": {
			const { meetingId, inputVersion, authorizationId, additionalCallLimit, allocatedCallLimit, concurrencyLimit, candidateText, scopeConfirmation, sourceStatementIds } = action;
			const allocation = allocatedCallLimit === void 0 ? 0 : allocatedCallLimit;
			if (!validId(meetingId) || !validRevision(inputVersion) || !inputVersion || !validId(authorizationId) || !validRevision(additionalCallLimit) || !validRevision(allocation) || !Number.isSafeInteger(additionalCallLimit + allocation) || !validRevision(concurrencyLimit) || concurrencyLimit < 1 || concurrencyLimit > additionalCallLimit + allocation || typeof candidateText !== "string" || !candidateText.trim() || candidateText.length > 4e3 || typeof scopeConfirmation !== "string" || !scopeConfirmation.trim() || scopeConfirmation.length > 1200 || !Array.isArray(sourceStatementIds) || sourceStatementIds.length < 1 || sourceStatementIds.length > 20 || !sourceStatementIds.every(validId) || new Set(sourceStatementIds).size !== sourceStatementIds.length) return null;
			command = {
				operation: action.operation,
				meetingId,
				inputVersion,
				authorizationId,
				additionalCallLimit,
				...allocation ? { allocatedCallLimit: allocation } : {},
				concurrencyLimit,
				candidateText,
				scopeConfirmation,
				sourceStatementIds
			};
			break;
		}
		case "claim-followup":
			if (!validId(action.meetingId)) return null;
			command = {
				operation: "claim-followup",
				meetingId: action.meetingId
			};
			break;
		case "claim":
			if (!validId(action.meetingId) || !validRevision(action.inputVersion) || !action.inputVersion || !validId(action.seatId) || !validId(action.requestId)) return null;
			command = {
				operation: action.operation,
				meetingId: action.meetingId,
				inputVersion: action.inputVersion,
				seatId: action.seatId,
				requestId: action.requestId,
				...discussion ? { discussion } : {}
			};
			break;
		case "dispatch":
		case "report": {
			if (!validId(action.meetingId) || !validRevision(action.inputVersion) || !action.inputVersion || !validId(action.seatId) || !validId(action.attemptId)) return null;
			const ref = record(action.followup);
			const candidate = parseDiscussion(ref?.candidate);
			if (action.followup !== void 0 && (!validId(ref?.requestId) || !validId(ref.referenceStatementId) || ref.candidate !== void 0 && !candidate)) return null;
			const followup = ref ? {
				requestId: ref.requestId,
				referenceStatementId: ref.referenceStatementId,
				...candidate ? { candidate } : {}
			} : void 0;
			const scope = {
				meetingId: action.meetingId,
				inputVersion: action.inputVersion,
				seatId: action.seatId,
				attemptId: action.attemptId,
				...discussion ? { discussion } : {},
				...followup ? { followup } : {}
			};
			if (action.operation === "dispatch") {
				if (!(action.exitCode === null || validRevision(action.exitCode) && action.exitCode <= 255) || typeof action.stdout !== "string" || typeof action.stderr !== "string") return null;
				command = {
					...scope,
					operation: action.operation,
					exitCode: action.exitCode,
					stdout: action.stdout,
					stderr: action.stderr
				};
			} else {
				if (!validId(action.messageId) || !validId(action.taskId) || !validId(action.dispatchId)) return null;
				command = {
					...scope,
					operation: action.operation,
					messageId: action.messageId,
					taskId: action.taskId,
					dispatchId: action.dispatchId
				};
			}
			break;
		}
		case "statements":
			if (!validId(action.meetingId) || action.after !== void 0 && !validRevision(action.after)) return null;
			command = {
				operation: action.operation,
				meetingId: action.meetingId,
				...action.after !== void 0 ? { after: action.after } : {}
			};
			break;
		case "statement":
			if (!validId(action.meetingId) || !validId(action.statementId) || action.offset !== void 0 && !validRevision(action.offset)) return null;
			command = {
				operation: action.operation,
				meetingId: action.meetingId,
				statementId: action.statementId,
				...action.offset !== void 0 ? { offset: action.offset } : {}
			};
			break;
		case "history":
			if (!validId(action.meetingId) || action.roundId !== void 0 && !validId(action.roundId)) return null;
			command = {
				operation: action.operation,
				meetingId: action.meetingId,
				...action.roundId ? { roundId: action.roundId } : {}
			};
			break;
		case "close":
		case "stop":
			if (!validId(action.meetingId)) return null;
			if (action.hostSummary !== void 0) {
				if (action.operation !== "close" || typeof action.hostSummary !== "string" || !action.hostSummary.trim() || action.hostSummary.length > 4e3) return null;
				command = {
					operation: "close",
					meetingId: action.meetingId,
					hostSummary: action.hostSummary
				};
			} else command = {
				operation: action.operation,
				meetingId: action.meetingId
			};
			break;
		default: return null;
	}
	return {
		protocolVersion: 1,
		commandId: item.commandId,
		issuedAt: item.issuedAt,
		action: command,
		actor: {
			projectId: actor.projectId,
			workspaceId: actor.workspaceId,
			root: actor.root,
			handle: actor.handle,
			incarnationId: actor.incarnationId,
			...typeof actor.runId === "string" ? { runId: actor.runId } : {}
		},
		runtime: {
			installationId: runtime.installationId,
			profileId: runtime.profileId
		}
	};
}
function deliveryName(command) {
	const parsed = parseCommand(command);
	if (!parsed) throw new Error("无效的协议命令。");
	const { actor, action, runtime } = parsed;
	const digest = createHash("sha256").update(JSON.stringify({
		actor,
		action,
		...runtime ? { runtime } : {}
	})).digest("hex");
	return `${parsed.commandId}.${digest}.json`;
}
async function readDelivery(directory, name) {
	if (!deliveryPattern.test(name)) throw new Error("无效的投递文件名。");
	const file = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const info = await file.stat();
		if (!info.isFile() || info.size > 13089280) throw new Error("协议文件类型或大小不合规。");
		const bytes = Buffer.allocUnsafe(info.size + 1);
		let offset = 0;
		while (offset < bytes.length) {
			const { bytesRead } = await file.read(bytes, offset, bytes.length - offset);
			if (bytesRead === 0) break;
			offset += bytesRead;
		}
		if (offset !== info.size) throw new Error("读取期间协议文件大小变化。");
		return JSON.parse(bytes.subarray(0, offset).toString("utf8"));
	} finally {
		await file.close();
	}
}
async function publishDelivery(directory, name, data) {
	if (!deliveryPattern.test(name)) throw new Error("无效的投递文件名。");
	const body = JSON.stringify(data);
	if (Buffer.byteLength(body) > 13089280) throw new Error(`协议文件超过 ${maximumDeliveryBytes} UTF-8 字节。`);
	const temporary = join(directory, `.${randomUUID()}.tmp`);
	await writeFile(temporary, body, {
		flag: "wx",
		mode: 384
	});
	try {
		await link(temporary, join(directory, name));
		return true;
	} catch (error) {
		if (error.code !== "EEXIST") throw error;
		await readDelivery(directory, name);
		return false;
	} finally {
		await unlink(temporary);
	}
}
async function takeGrant(directory, attemptId) {
	if (!validId(attemptId)) throw new Error("无效的派发授权标识。");
	try {
		await mkdir(join(directory, `.grant-${attemptId}`), { mode: 448 });
		return true;
	} catch (error) {
		if (error.code === "EEXIST") return false;
		throw error;
	}
}
async function listDeliveries(directory) {
	return (await readdir(directory)).filter((name) => deliveryPattern.test(name)).sort();
}
async function removeDelivery(directory, name) {
	if (!deliveryPattern.test(name)) throw new Error("无效的投递文件名。");
	try {
		await unlink(join(directory, name));
	} catch (error) {
		if (!isMissing(error)) throw error;
	}
}
// src/plugin/native-process.ts
/** Match Node's Windows env selection, without forwarding duplicate case variants. */
function processEnvironment(env) {
	if (process.platform !== "win32") return env;
	const result = {};
	for (const key of Object.keys(env).sort()) {
		const name = key.toUpperCase();
		if (!Object.hasOwn(result, name)) result[name] = env[key];
	}
	return result;
}
function integrationCliCommand(env) {
	return env.ORCA_CLI_COMMAND ?? (env.ORCA_DEV_REPO_ROOT ? "orca-dev" : process.platform === "linux" ? "orca-ide" : "orca");
}
function nativeCommand(command) {
	if (process.platform === "win32" && ![".exe", ".com"].includes(extname(command).toLowerCase())) throw new Error(`Windows 需要原生 .exe/.com 可执行程序：${command}；Orca 请在设置中注册官方原生 CLI，不执行 .cmd/.bat 或猜测应用内部入口。`);
}
async function executable(command, environment) {
	const env = processEnvironment(environment);
	let names = [command];
	if (process.platform === "win32") {
		if (extname(command)) nativeCommand(command);
		else names = (env.PATHEXT ?? ".COM;.EXE").split(";").map((value) => value.toLowerCase()).filter((value) => value === ".exe" || value === ".com").map((extension) => `${command}${extension}`);
	}
	const paths = isAbsolute(command) ? names : (env.PATH ?? "").split(delimiter).map((path) => process.platform === "win32" ? path.replace(/^"(.*)"$/, "$1") : path).filter(isAbsolute).flatMap((path) => names.map((name) => join(path, name)));
	let denied;
	for (const path of paths) try {
		await access(path, process.platform === "win32" ? constants.R_OK : constants.X_OK);
		const canonical = await realpath(path);
		if ((await lstat(canonical)).isFile()) return canonical;
	} catch (error) {
		const code = error.code;
		if (code === "EACCES" || code === "EPERM") denied = error;
		else if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
	}
	if (denied) throw new Error(`无法访问可执行程序 ${command}：${denied.message}`, { cause: denied });
	throw new Error(`找不到可执行程序：${command}${process.platform === "win32" ? "；需要 PATH 中的独立 node.exe 和官方 Orca 原生 CLI（.exe/.com）" : ""}`);
}
var exec = promisify(execFile);
function executeNative(file, args, options) {
	nativeCommand(file);
	return exec(file, args, {
		...options,
		...options.env ? { env: processEnvironment(options.env) } : {},
		encoding: "utf8",
		shell: false,
		windowsHide: true
	});
}
export { record as C, pluginRequests as D, panelChanged as E, parseConfiguration as S, maxFollowupQuestion as T, validId as _, commandLifetime as a, identity as b, listDeliveries as c, plainDirectory as d, publishDelivery as f, takeGrant as g, removeDelivery as h, processEnvironment as i, maximumDeliveryBytes as l, regularDatabase as m, executeNative as n, deliveryName as o, readDelivery as p, integrationCliCommand as r, isMissing as s, executable as t, parseCommand as u, samePath as v, validRevision as w, isAgentId as x, sqliteFilename as y };
