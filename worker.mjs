import { C as record, D as pluginRequests, E as panelChanged, S as parseConfiguration, _ as validId, b as identity, c as listDeliveries, d as plainDirectory, f as publishDelivery, h as removeDelivery, i as processEnvironment, m as regularDatabase, o as deliveryName, p as readDelivery, s as isMissing, u as parseCommand, w as validRevision, x as isAgentId, y as sqliteFilename } from "./node-native-process-C0gISC2z.mjs";
import { a as verifyHost, c as verifyRecoveryClosure, i as repositorySelector, n as hasRun, o as verifyLocalHost, s as verifyRecoveryCaller } from "./node-host-identity-D2klHfuZ.mjs";
import { a as failure, i as MeetingStore, l as validQuestion, n as readApplicationRuntime, o as probeSQLite, r as readInstalledApplication, s as success, t as applicationDirectories, u as dispatchName } from "./node-application-runtime-Ci57c9mi.mjs";
import { n as readReminderReceipt, t as beginReminder } from "./node-reminder-bridge-BkbEH6yE.mjs";
import { a as parseOwner, i as ownerFilename, l as validProcessId, n as integrationFileByteLimit, o as readLocalInstance, r as integrationOwner, s as readOwnedFile, t as contentHash } from "./node-skill-entry-CsTekATn.mjs";
import { n as queryIntegrationCli, r as queryIntegrationResult, t as loadIntegrationResources } from "./node-integration-resources-CZV3-q48.mjs";
import { createHash, randomUUID } from "node:crypto";
import { link, lstat, mkdtemp, open, readdir, realpath, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
// src/plugin/agent-catalog.ts
async function readAgentCatalog(query) {
	let response;
	try {
		response = await query(["agent", "installed"]);
	} catch (error) {
		throw new Error("无法执行 Orca agent installed 或读取其结果。", { cause: error });
	}
	const rows = record(response)?.agents;
	if (!Array.isArray(rows)) throw new Error("Orca Agent 目录没有返回 agents 列表。");
	const agents = [];
	const seen = /* @__PURE__ */ new Set();
	for (const [index, item] of rows.entries()) {
		const row = record(item);
		if (!row || !isAgentId(row.id) || typeof row.name !== "string" || !row.name.trim() || typeof row.default !== "boolean") throw new Error(`Orca Agent 目录第 ${index + 1} 项格式无效。`);
		if (seen.has(row.id)) throw new Error(`Orca Agent 目录第 ${index + 1} 项的标识重复。`);
		seen.add(row.id);
		agents.push({
			id: row.id,
			name: row.name,
			default: row.default
		});
	}
	return { agents };
}
// src/plugin/proposal-evidence.ts
function parseJSON(value) {
	if (typeof value !== "string") return value;
	try {
		return JSON.parse(value);
	} catch {
		return null;
	}
}
async function proveDispatch(action, actor, target, query, name) {
	if (!target) return { status: "mismatch" };
	const envelope = record(parseJSON(action.stdout));
	const result = record(envelope?.result);
	if (result?.runId !== void 0 && result.runId !== actor.runId) return { status: "mismatch" };
	if (action.exitCode !== 0 || !result || envelope?.ok !== true || result.state !== "ready") {
		const code = record(envelope?.error)?.code;
		return { status: action.exitCode !== null && action.exitCode !== 0 && envelope?.ok === false && code === "invalid_argument" && !result ? "failed" : "unknown" };
	}
	const launch = record(result.launch);
	if (result.runId !== actor.runId || record(result.mode)?.mode !== "terminal" || result.stage !== "input_accepted" || record(launch?.requested)?.agent !== target.agent || record(launch?.effective)?.agent !== target.agent || typeof result.taskId !== "string" || !/^task_[a-zA-Z0-9_-]+$/.test(result.taskId) || typeof result.dispatchId !== "string" || !/^ctx_[a-zA-Z0-9_-]+$/.test(result.dispatchId) || !Array.isArray(result.effects)) return { status: "mismatch" };
	const effects = result.effects.map(record);
	const terminals = effects.filter((effect) => effect?.role === "agent" && effect.kind === "terminal");
	const accepted = effects.filter((effect) => effect?.kind === "dispatch_input" && effect.role === "agent");
	const terminal = terminals[0]?.id;
	if (terminals.length !== 1 || terminals[0]?.action !== "created" || typeof terminal !== "string" || !/^term_[\w-]+$/.test(terminal) || terminal === actor.handle || accepted.length !== 1 || accepted[0]?.id !== terminal || accepted[0]?.state !== "accepted") return { status: "mismatch" };
	let observed, taskList;
	try {
		const [workerReply, taskReply] = await Promise.all([query([
			"orchestration",
			"worker-show",
			"--dispatch",
			result.dispatchId,
			"--full"
		]), query([
			"orchestration",
			"task-list",
			"--run",
			actor.runId,
			"--brief",
			"--full"
		])]);
		observed = record(workerReply);
		taskList = record(taskReply);
	} catch {
		return { status: "unknown" };
	}
	const dispatch = record(observed?.dispatch);
	const worker = record(observed?.worker);
	const options = record(worker?.startOptions);
	const verifiedLaunch = record(options?.launch);
	if (!Array.isArray(taskList?.tasks)) return { status: "unknown" };
	const tasks = taskList.tasks.map(record).filter((task) => task?.id === result.taskId);
	if (!tasks.length) return { status: "unknown" };
	if (tasks.length !== 1 || tasks[0]?.run_id !== actor.runId || tasks[0]?.task_title !== name || tasks[0]?.created_by_terminal_handle !== actor.handle) return { status: "mismatch" };
	if (dispatch?.id !== result.dispatchId || dispatch.taskId !== result.taskId || dispatch.runId !== actor.runId || dispatch.assigneeHandle !== terminal || worker?.agentTerminalHandle !== terminal || options?.agent !== target.agent || options.resolvedWorktreeId !== worker?.worktreeId || record(verifiedLaunch?.effective)?.agent !== target.agent) return { status: "mismatch" };
	const worktreeId = worker?.worktreeId;
	if (worktreeId !== actor.workspaceId) {
		const prefix = `${actor.projectId.slice(5)}::`;
		if (typeof worktreeId !== "string" || !worktreeId.startsWith(prefix) || await realpath(worktreeId.slice(prefix.length)).catch(() => null) !== actor.root) return { status: "mismatch" };
	}
	return {
		status: "dispatched",
		agent: target.agent,
		terminal,
		taskId: result.taskId,
		dispatchId: result.dispatchId
	};
}
async function proveReport(action, actor, target, query) {
	if (!target?.terminal || target.taskId !== action.taskId || target.dispatchId !== action.dispatchId) return { status: "unverified" };
	let response;
	try {
		response = record(await query([
			"orchestration",
			"inbox",
			"--terminal",
			`run:${actor.runId}`,
			"--run",
			actor.runId,
			"--limit",
			"50",
			"--full"
		]));
	} catch {
		return { status: "unverified" };
	}
	if (!Array.isArray(response?.messages)) return { status: "unverified" };
	const entry = response.messages.map(record).find((item) => item?.id === action.messageId);
	const payload = record(parseJSON(entry?.payload));
	if (!entry || entry.run_id !== actor.runId || entry.type !== "worker_done" || entry.from_handle !== target.terminal && entry.from_handle !== `dispatch:${action.dispatchId}` || payload?.taskId !== action.taskId || payload.dispatchId !== action.dispatchId) return { status: "unverified" };
	const original = {
		from: String(entry.from_handle),
		payload: entry.payload,
		body: entry.body
	};
	if (payload.outcome === "failed") return {
		status: "failed",
		original
	};
	const body = record(parseJSON(entry.body));
	if (payload.outcome !== "succeeded" || body?.meetingId !== action.meetingId || body.inputVersion !== action.inputVersion || body.seatId !== action.seatId || body.attemptId !== action.attemptId || body.taskId !== action.taskId || body.dispatchId !== action.dispatchId) return {
		status: "unverified",
		original
	};
	if (action.followup) {
		const ref = record(body.followup);
		const candidate = record(ref?.candidate);
		const expected = action.followup.candidate;
		const answer = body.answer;
		if (body.kind !== "followup" || body.discussion !== void 0 || ref?.requestId !== action.followup.requestId || ref.referenceStatementId !== action.followup.referenceStatementId || (expected ? candidate?.roundId !== expected.roundId || candidate.candidateId !== expected.candidateId || candidate.candidateRevision !== expected.candidateRevision : ref.candidate !== void 0) || typeof answer !== "string" || !answer.trim() || answer.length > 4e3 || answer.includes("\0") || Buffer.from(answer).toString() !== answer) return {
			status: "unverified",
			original
		};
		return {
			status: "answered",
			proposal: answer,
			original
		};
	}
	if (body.followup !== void 0) return {
		status: "unverified",
		original
	};
	if (action.discussion) {
		const ref = record(body.discussion);
		const { stance, reason, suggestion } = body;
		if (body.kind !== "discussion" || ref?.roundId !== action.discussion.roundId || ref.candidateId !== action.discussion.candidateId || ref.candidateRevision !== action.discussion.candidateRevision || stance !== "endorse" && stance !== "object" && stance !== "abstain" || typeof reason !== "string" || !reason.trim() || reason.length > 4e3 || suggestion !== void 0 && (typeof suggestion !== "string" || suggestion.length > 1200)) return {
			status: "unverified",
			original
		};
		return {
			status: "answered",
			proposal: reason,
			vote: {
				stance,
				reason,
				...suggestion !== void 0 ? { suggestion } : {}
			},
			original
		};
	}
	if (body.discussion !== void 0 || body.kind !== void 0 && body.kind !== "proposal" || typeof body.proposal !== "string" || !body.proposal.trim() || body.proposal.length > 4e3) return {
		status: "unverified",
		original
	};
	return {
		status: "answered",
		proposal: body.proposal,
		original
	};
}
// src/plugin/decision-package.ts
function collectDecisionPackage(store, meetingId) {
	let stage = "读取会议";
	try {
		const saved = store.meeting(meetingId);
		if (!saved) return failure("meeting_not_found", `找不到会议 ${meetingId}。`);
		if (saved.closedAt === null) return failure("meeting_not_closed", `会议 ${meetingId} 尚未正式闭会，不能读取完整决策包。`);
		const meeting = {
			...store.visible(saved),
			closedAt: saved.closedAt
		};
		const data = {
			readAt: Date.now(),
			meeting,
			rounds: [],
			statements: [],
			followups: []
		};
		stage = "枚举全部讨论轮次";
		for (const plan of store.discussions.list(meetingId)) {
			const roundId = plan.round.roundId;
			stage = `读取轮次 ${roundId} 的正式投影`;
			const history = store.meeting(meetingId, roundId);
			if (!history) return failure("storage_unavailable", `会议 ${meetingId}：${stage}时找不到已枚举轮次。`);
			const projected = store.visible(history);
			if (!projected.discussion) return failure("storage_unavailable", `会议 ${meetingId}：${stage}缺少候选。`);
			data.rounds.push({
				round: projected.discussion,
				scopeConfirmation: plan.scopeConfirmation,
				materialStatementIds: plan.materials.map((material) => material.statementId),
				phase: projected.phase,
				...projected.conclusion ? { conclusion: projected.conclusion } : {},
				seatProgress: projected.seatProgress,
				budget: projected.budget
			});
		}
		let after = 0;
		do {
			stage = `读取发言列表（游标 ${after}）`;
			const page = store.firstRound.list({
				meetingId,
				after
			}, store.discussions.exists);
			if (!page.ok) return failure(page.error.code, `会议 ${meetingId}：${stage}失败：${page.error.message}`);
			for (const item of page.value.items) {
				stage = `读取发言 ${item.statementId} 的完整正文和建议`;
				const row = store.firstRound.statement(meetingId, item.statementId, store.discussions.exists);
				if (!row) return failure("statement_not_found", `会议 ${meetingId}：${stage}时找不到已枚举发言。`);
				if (row.round_id && item.kind !== "discussion") return failure("storage_unavailable", `会议 ${meetingId}：${stage}缺少正式立场。`);
				const { preview: _preview, ...label } = item;
				data.statements.push({
					...label,
					text: row.body,
					...row.suggestion != null ? { suggestion: row.suggestion } : {}
				});
			}
			if (page.value.nextCursor === null) break;
			after = page.value.nextCursor;
		} while (true);
		after = 0;
		do {
			stage = `读取追问列表（游标 ${after}）`;
			const page = store.followups.list(meetingId, after);
			for (const item of page.items) {
				stage = `读取追问 ${item.requestId} 的问题和候选背景`;
				const detail = store.followups.read(meetingId, item.requestId);
				if (!detail) return failure("followup_not_found", `会议 ${meetingId}：${stage}时找不到已枚举追问。`);
				data.followups.push(detail);
			}
			if (page.nextCursor === null) break;
			after = page.nextCursor;
		} while (true);
		stage = "关联正式材料来源";
		const statements = new Map(data.statements.map((statement) => [statement.statementId, statement]));
		const rounds = new Map(data.rounds.map((round) => [round.round.roundId, round.round]));
		const followups = new Map(data.followups.map((followup) => [followup.requestId, followup]));
		const requireStatement = (id, source) => statements.has(id) ? void 0 : failure("statement_not_found", `会议 ${meetingId}：${stage}，${source}引用的发言 ${id} 不存在或不属于本会。`);
		const requireRound = (ref, source) => {
			const round = rounds.get(ref.roundId);
			return round && round.candidate.candidateId === ref.candidateId && round.candidate.revision === ref.candidateRevision ? void 0 : failure("discussion_mismatch", `会议 ${meetingId}：${stage}，${source}引用的轮次 ${ref.roundId}、候选 ${ref.candidateId} 第 ${ref.candidateRevision} 版不存在或不匹配。`);
		};
		for (const round of data.rounds) {
			const source = `轮次 ${round.round.roundId}`;
			for (const ids of [
				round.round.candidate.sourceStatementIds,
				round.materialStatementIds,
				round.conclusion?.statementIds
			]) {
				if (!ids) continue;
				for (const id of ids) {
					const missing = requireStatement(id, source);
					if (missing) return missing;
				}
			}
		}
		if (meeting.discussion) {
			const missing = requireRound({
				roundId: meeting.discussion.roundId,
				candidateId: meeting.discussion.candidate.candidateId,
				candidateRevision: meeting.discussion.candidate.revision
			}, "会议当前候选");
			if (missing) return missing;
		}
		if (meeting.conclusion) {
			const missing = requireRound(meeting.conclusion, "会议结论");
			if (missing) return missing;
			for (const id of meeting.conclusion.statementIds) {
				const missing = requireStatement(id, "会议结论");
				if (missing) return missing;
			}
		}
		for (const statement of data.statements) {
			if (statement.kind === "discussion" || statement.kind === "followup_answer" && statement.candidate) {
				const missing = requireRound(statement.kind === "discussion" ? statement : statement.candidate, `发言 ${statement.statementId}`);
				if (missing) return missing;
			}
			if (statement.kind === "followup_answer") {
				if (!followups.has(statement.requestId)) return failure("followup_not_found", `会议 ${meetingId}：${stage}，回答 ${statement.statementId} 的追问 ${statement.requestId} 不存在。`);
				const missing = requireStatement(statement.referenceStatementId, `回答 ${statement.statementId}`);
				if (missing) return missing;
			}
		}
		for (const followup of data.followups) {
			const source = `追问 ${followup.requestId}`;
			const missing = requireStatement(followup.referenceStatementId, source);
			if (missing) return missing;
			if (followup.candidate) {
				const missing = requireRound(followup.candidate, source);
				if (missing) return missing;
			}
			if (followup.answerStatementId) {
				const missing = requireStatement(followup.answerStatementId, source);
				if (missing) return missing;
			}
		}
		stage = "核对已回答的正式正文";
		const missing = store.firstRound.missingAnsweredStatement(meetingId, store.discussions.exists);
		if (missing) {
			const context = missing.round_id ? `讨论轮次 ${missing.round_id}` : missing.followup_request ? `追问 ${missing.followup_request}` : "首轮";
			return failure("statement_not_found", `会议 ${meetingId}：${stage}，${context}、席位 ${missing.seat_id}、输入版本 ${missing.input_version}、attempt ${missing.id} 已回答但缺少正文。`);
		}
		stage = "生成 Markdown";
		return success({
			package: data,
			markdown: decisionMarkdown(data)
		});
	} catch (error) {
		throw new Error(`会议 ${meetingId}：${stage}失败。`, { cause: error });
	}
}
function literal(text, language = "text") {
	let length = 3;
	for (const match of text.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1);
	const fence = "`".repeat(length);
	return `${fence}${language}\n${text}\n${fence}`;
}
var metadata = (value) => literal(JSON.stringify(value, null, 2), "json");
function decisionMarkdown(data) {
	const { configuration, discussion, conclusion, hostSummary, ...meeting } = data.meeting;
	const lines = [
		"# Refra 已闭会议完整决策包",
		"",
		"## 会议信息",
		metadata({
			readAt: data.readAt,
			...meeting
		}),
		"",
		"## 会议配置",
		metadata(configuration),
		"",
		"## 会议结论",
		conclusion ? metadata(conclusion) : "服务未返回正式结论。"
	];
	if (discussion) lines.push("当前候选引用：", metadata({
		roundId: discussion.roundId,
		candidateId: discussion.candidate.candidateId,
		candidateRevision: discussion.candidate.revision
	}));
	lines.push("", "## 候选方案");
	if (!data.rounds.length) lines.push("没有正式候选轮次。");
	for (const item of data.rounds) {
		const { round, scopeConfirmation, ...state } = item;
		const { candidate, ...limits } = round;
		const { text, ...reference } = candidate;
		lines.push("", `### 第 ${round.roundNumber} 轮 · 候选第 ${candidate.revision} 版`, metadata({
			...limits,
			candidate: reference,
			...state
		}), "评审范围：", literal(scopeConfirmation), "候选原文：", literal(text));
	}
	lines.push("", "## 全部正式发言", "成员建议保留为建议，不代表执行承诺，也不表示异议已解决。");
	if (!data.statements.length) lines.push("没有正式发言。");
	for (const [index, statement] of data.statements.entries()) {
		const { text, suggestion, ...source } = statement;
		const kind = statement.kind === "proposal" ? "首轮提案" : statement.kind === "discussion" ? "讨论表态" : "追问回答（不投票）";
		lines.push("", `### 发言 ${index + 1} · ${kind}`, metadata(source), "正文：", literal(text));
		if (suggestion !== void 0) lines.push("成员建议：", literal(suggestion));
	}
	lines.push("", "## 全部追问", "回答正文保留在“全部正式发言”中，使用 answerStatementId 关联。提醒为读取时的运行状态，不是决策材料修订。");
	if (!data.followups.length) lines.push("没有追问记录。");
	for (const [index, followup] of data.followups.entries()) {
		const { question, ...source } = followup;
		lines.push("", `### 追问 ${index + 1}`, metadata(source), "问题原文：", literal(question));
		if (!followup.answerStatementId) lines.push("本条追问没有正式回答记录；状态和原因见上方记录。");
	}
	lines.push("", "## 原主持总结", "主持整理，非成员表态。", hostSummary === void 0 ? "未保存原主持总结。" : literal(hostSummary), "");
	return lines.join("\n\n");
}
// src/plugin/host-service.ts
async function discoverScopes(workspaces, loadProjects, application) {
	if (!application) throw new Error("缺少应用上下文；不会发现项目协议。");
	const candidates = [];
	for (const row of workspaces) {
		if (row.hostId !== "local" || !row.projectId) continue;
		try {
			const root = await realpath(row.path);
			const projectId = repositorySelector(row.projectId);
			if (!projectId) continue;
			if (await applicationDirectories(application, {
				projectId,
				workspaceId: row.id,
				root
			})) candidates.push({
				projectId: row.projectId,
				workspaceId: row.id,
				root
			});
		} catch {
			continue;
		}
	}
	if (!candidates.length) return [];
	const projects = await loadProjects();
	if (!projects) return [];
	const scopes = [];
	for (const candidate of candidates) {
		const projectsForId = projects.filter((row) => row.hostId === "local" && row.id === candidate.projectId);
		if (projectsForId.length !== 1 || projectsForId[0].kind !== "git" || await realpath(projectsForId[0].path).catch(() => null) !== candidate.root) continue;
		if (candidates.filter((row) => row.root === candidate.root).length !== 1) continue;
		scopes.push(candidate);
	}
	return scopes;
}
async function assertApplicationIdle(application, sqlite) {
	const root = join(application.installationRoot, "installations", application.installationId, "profiles", application.profileId, "protocol-v1", "local");
	let entries;
	try {
		entries = await readdir(root, { withFileTypes: true });
	} catch (error) {
		if (isMissing(error)) return;
		throw error;
	}
	if (!sqlite) throw new Error("无法核对应用会议 SQLite；不会更改安装。");
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const filename = await regularDatabase(join(root, entry.name));
		try {
			await lstat(filename);
		} catch (error) {
			if (isMissing(error)) continue;
			throw error;
		}
		const database = new sqlite.DatabaseSync(sqliteFilename(filename), { readOnly: true });
		try {
			const meeting = database.prepare("SELECT id FROM meetings WHERE closed_at IS NULL LIMIT 1").get();
			if (meeting) throw new Error(`应用仍有活动会议 ${String(meeting.id)}（${filename}）；请在原主持核对在途工作并闭会后更改安装。`);
		} finally {
			database.close();
		}
	}
}
function createHostService(options) {
	if (!options.application) throw new Error("缺少应用上下文；不会读取项目会议库。");
	const directories = (scope, create = false) => {
		const projectId = repositorySelector(scope.projectId);
		if (!projectId) throw new Error("应用项目身份无效。");
		return applicationDirectories(options.application, {
			...scope,
			projectId
		}, create);
	};
	async function openStore(scope) {
		const dirs = await directories(scope);
		if (!dirs || !options.sqlite) return null;
		const filename = await regularDatabase(dirs.state);
		try {
			await lstat(filename);
		} catch (error) {
			if (isMissing(error)) return null;
			throw error;
		}
		return new MeetingStore(options.sqlite, filename, scope, true);
	}
	async function readConfiguration(scope) {
		if (!options.sqlite) throw new Error("当前 Orca Worker 无法读取准备配置 SQLite。");
		const store = await openStore(scope);
		if (!store) return {
			revision: 0,
			configuration: null
		};
		try {
			return store.readConfiguration();
		} finally {
			store.close();
		}
	}
	async function saveConfiguration(scope, expectedRevision, configuration) {
		if (!options.sqlite) return failure("sqlite_unavailable", "当前 Orca Worker 无法保存准备配置 SQLite。");
		const dirs = await directories(scope, true);
		if (!dirs) throw new Error("无法初始化应用准备配置目录。");
		const store = new MeetingStore(options.sqlite, await regularDatabase(dirs.state), scope);
		try {
			return store.saveConfiguration(expectedRevision, configuration);
		} finally {
			store.close();
		}
	}
	async function history(scope, meetingId, roundId) {
		const store = await openStore(scope);
		if (!store) return failure("meeting_not_found", "找不到此会议。");
		try {
			const meeting = store.meeting(meetingId, roundId);
			return meeting ? success(store.visible(meeting)) : failure("meeting_not_found", "找不到此会议。");
		} finally {
			store.close();
		}
	}
	async function readDecisionPackage(scope, meetingId) {
		if (!options.sqlite) return failure("sqlite_unavailable", "当前 Orca Worker 无法读取 SQLite。");
		let store = null;
		try {
			store = await openStore(scope);
			if (!store) return failure("meeting_not_found", `找不到会议 ${meetingId}。`);
			return collectDecisionPackage(store, meetingId);
		} catch (error) {
			options.report(`读取会议 ${meetingId} 的完整决策包失败`, error);
			const detail = error instanceof Error ? error.message : String(error);
			return failure("storage_unavailable", `读取会议 ${meetingId} 的完整决策包失败：${detail}`);
		} finally {
			store?.close();
		}
	}
	async function listHistory(scope, { before }) {
		if (!options.sqlite) return failure("sqlite_unavailable", "当前 Orca Worker 无法读取 SQLite。");
		const store = await openStore(scope);
		if (!store) return success({
			items: [],
			nextCursor: null
		});
		try {
			return success(store.listHistory(before));
		} finally {
			store.close();
		}
	}
	async function statements(scope, query) {
		const store = await openStore(scope);
		if (!store) return failure("meeting_not_found", "找不到此会议。");
		try {
			if (!store.meeting(query.meetingId)) return failure("meeting_not_found", "找不到此会议。");
			return store.firstRound.list(query, store.discussions.exists);
		} finally {
			store.close();
		}
	}
	async function statement(scope, query) {
		const store = await openStore(scope);
		if (!store) return failure("statement_not_found", "找不到发言。");
		try {
			return store.firstRound.page(query, store.discussions.exists);
		} finally {
			store.close();
		}
	}
	async function listFollowups(scope, input) {
		const store = await openStore(scope);
		if (!store) return failure("meeting_not_found", "找不到此会议。");
		try {
			return store.meeting(input.meetingId) ? success(store.followups.list(input.meetingId, input.after)) : failure("meeting_not_found", "找不到此会议。");
		} finally {
			store.close();
		}
	}
	async function readFollowup(scope, input) {
		const store = await openStore(scope);
		if (!store) return failure("followup_not_found", "找不到此追问。");
		try {
			const item = store.followups.read(input.meetingId, input.requestId);
			return item ? success(item) : failure("followup_not_found", "找不到此追问。");
		} finally {
			store.close();
		}
	}
	async function followupRejection(scope, store, input, owner = store.owner(input.meetingId)) {
		const capability = store.followupCapability(input);
		if (!capability.enabled) return capability.reason;
		const reminder = options.reminderAvailability ? await options.reminderAvailability(scope) : "permission_required";
		if (reminder) return reminder;
		const binding = owner && await verifyHost(owner, options.query);
		if (binding !== "bound") return binding === "expired" ? "host_binding_expired" : "host_binding_unverified";
		const agent = store.meeting(input.meetingId)?.configuration.seats.find((seat) => seat.seatId === input.targetSeatId)?.agent;
		let agents;
		try {
			agents = await options.agents?.();
		} catch (error) {
			options.report("核对追问目标 Agent 失败", error);
		}
		if (!agents) return "agent_catalog_unavailable";
		if (!agent || !agents.has(agent)) return "agent_unavailable";
	}
	async function followupCapability(scope, input) {
		if (!options.sqlite) return success({
			enabled: false,
			reason: "sqlite_unavailable"
		});
		const store = await openStore(scope);
		if (!store) return success({
			enabled: false,
			reason: "meeting_not_found"
		});
		try {
			const reason = await followupRejection(scope, store, input);
			return success(reason ? {
				enabled: false,
				reason
			} : { enabled: true });
		} finally {
			store.close();
		}
	}
	async function submitFollowup(scope, input, stillCurrent) {
		if (!validQuestion(input.question)) return failure("invalid_input", "追问正文为空、太长或含无效字符。");
		const readonly = await openStore(scope);
		if (!readonly || !options.sqlite) return failure(options.sqlite ? "meeting_not_found" : "sqlite_unavailable", "未找到可写入的活动会议。");
		let owner;
		try {
			const prior = readonly.followups.replay(input);
			if (prior) return prior;
			owner = readonly.owner(input.meetingId);
			const reason = await followupRejection(scope, readonly, input, owner);
			if (reason) return failure(reason, "此追问无法排队；请保留问题草稿。");
		} finally {
			readonly.close();
		}
		if (!owner) return failure("host_binding_unverified", "无法确认主持；追问未排队。");
		const dirs = await directories(scope);
		if (!dirs) return failure("storage_unavailable", "找不到原会议库。");
		const filename = await regularDatabase(dirs.state);
		if (!await stillCurrent()) return failure("project_changed", "当前工作区已变化；追问未排队。");
		const store = new MeetingStore(options.sqlite, filename, scope);
		try {
			const result = store.submitFollowup(input, owner);
			if (result.ok) options.changed(scope.projectId);
			return result;
		} finally {
			store.close();
		}
	}
	async function view(scope) {
		const store = await openStore(scope);
		if (!store) return {
			state: "unbound",
			reason: options.sqlite ? "host_binding_required" : "host_binding_unverified"
		};
		let host, active;
		try {
			const meeting = store.meeting();
			active = meeting && store.visible(meeting);
			host = active ? store.owner(active.meetingId) : store.lastOwner();
		} finally {
			store.close();
		}
		const binding = host ? await verifyHost(host, options.query) : "unverified";
		if (active) {
			const { closedAt: _closedAt, ...summary } = active;
			return {
				state: "meeting",
				binding,
				...summary
			};
		}
		if (!host) return {
			state: "unbound",
			reason: "host_binding_required"
		};
		if (binding === "bound") return {
			state: "empty",
			binding
		};
		return {
			state: "unbound",
			reason: binding === "expired" ? "host_binding_expired" : "host_binding_unverified"
		};
	}
	async function consume(scope, alive) {
		const { application } = options;
		const dirs = await directories(scope);
		if (!dirs) return;
		for (const name of (await listDeliveries(dirs.inbox)).slice(0, 8)) {
			if (!alive()) return;
			const commandId = name.split(".")[0];
			const emit = async (result, grant) => {
				await publishDelivery(dirs.receipts, name, {
					commandId,
					result,
					...grant ? { grant } : {}
				});
				await removeDelivery(dirs.inbox, name);
			};
			try {
				await readDelivery(dirs.receipts, name);
				await removeDelivery(dirs.inbox, name);
				continue;
			} catch (error) {
				if (!isMissing(error)) {
					options.report("无法核对已有主持回执", error);
					continue;
				}
			}
			let raw;
			try {
				raw = await readDelivery(dirs.inbox, name);
			} catch (error) {
				if (isMissing(error)) continue;
				options.report("读取主持命令失败", error);
				await emit(failure("protocol_invalid", "命令文件不是合法的有界 JSON。"));
				continue;
			}
			const command = parseCommand(raw);
			if (!command || deliveryName(command) !== name) {
				await emit(failure("protocol_invalid", "协议版本、命令字段或文件名无效。"));
				continue;
			}
			if (command.runtime.installationId !== application.installationId || command.runtime.profileId !== application.profileId) {
				await emit(failure("protocol_invalid", "命令不属于当前应用安装命名空间。"));
				continue;
			}
			const actor = command.actor;
			if (actor.root !== scope.root || actor.workspaceId !== scope.workspaceId || actor.projectId !== repositorySelector(scope.projectId)) {
				await emit(failure("project_root_unverified", "命令不是来自该项目唯一的本地主工作区。"));
				continue;
			}
			if (!options.sqlite) {
				await emit(failure("sqlite_unavailable", "当前 Orca Worker 无内置 SQLite；未修改绑定或会议。"));
				continue;
			}
			const filename = await regularDatabase(dirs.state);
			const store = new MeetingStore(options.sqlite, filename, scope);
			try {
				const prior = store.receipt(command);
				if (prior) {
					await emit(prior);
					continue;
				}
				const fresh = () => command.issuedAt >= options.startedAt && command.issuedAt <= Date.now() + 1e3 && Date.now() - command.issuedAt <= 3e4;
				const expired = failure("command_expired", "命令来自旧 Worker 或已过期；未执行，请先核对原回执。");
				let proceeded = false;
				let recovered = false;
				let result;
				if (!fresh()) result = store.apply(command, () => expired);
				else if (command.action.operation === "recover-host" || command.action.operation === "prepare-recover") {
					const action = command.action;
					const caller = await verifyRecoveryCaller(actor, options.query);
					const old = caller ? store.owner(action.meetingId) : null;
					const closure = old?.handle === action.expectedOwner && old.runId === action.expectedRun ? await verifyRecoveryClosure(old, options.query) : void 0;
					if (!alive()) return;
					result = store.apply(command, () => {
						if (!fresh()) return expired;
						if (!caller) return failure("host_binding_unverified", "无法核实当前本地主工作区的终端和协调者 Run。");
						const outcome = store.recoverHost(action, actor, old, closure, caller.objective);
						recovered = outcome.changed === true;
						return outcome.result;
					});
				} else {
					const verification = await (hasRun(actor) ? verifyHost(actor, options.query) : verifyLocalHost(actor, options.query));
					const evidence = {};
					const { action } = command;
					if (verification === "bound" && hasRun(actor) && "meetingId" in action && store.owns(action.meetingId, actor)) {
						if (action.operation === "claim" || action.operation === "claim-followup") try {
							evidence.agents = await options.agents?.();
						} catch (error) {
							options.report("核对席位 Agent 失败", error);
						}
						else if (action.operation === "dispatch" && !store.inheritedProposal(action)) evidence.dispatch = await proveDispatch(action, actor, store.target(action), options.query, dispatchName(action.attemptId));
						else if (action.operation === "report" && !store.inheritedProposal(action)) evidence.report = await proveReport(action, actor, store.target(action), options.query);
					}
					if (!alive()) return;
					result = store.apply(command, () => {
						if (!fresh()) return expired;
						if (verification !== "bound") return failure(verification === "expired" ? "host_binding_expired" : "host_binding_unverified", "无法确认原主持终端和 Run。");
						proceeded = true;
						return store.mutate(command, evidence);
					});
				}
				let grant;
				const { action } = command;
				if (proceeded && result.ok && result.value.state === "claimed" && (action.operation === "claim" || action.operation === "claim-followup")) grant = store.grant(action, result.value.attemptId, commandId);
				if (recovered) options.changed(scope.projectId);
				await emit(result, grant);
				if (proceeded && ![
					"status",
					"configuration",
					"prepare-create",
					"history",
					"statements",
					"statement"
				].includes(action.operation) && (result.ok || action.operation === "report" || action.operation === "claim-followup")) options.changed(scope.projectId);
			} catch (error) {
				options.report("处理主持命令失败", error);
			} finally {
				store.close();
			}
		}
	}
	async function notifyFollowups(scope, alive) {
		const { reminderBridge: bridge, sqlite } = options;
		if (!bridge || !sqlite || !alive()) return;
		const reader = await openStore(scope);
		if (!reader) return;
		let ready, owner, started;
		try {
			const meeting = reader.meeting();
			if (meeting) {
				ready = reader.readyFollowup(meeting);
				owner = ready && ready.reminder_started === null ? reader.owner(meeting.meetingId) : null;
			}
			started = reader.followups.reminderAttempts();
		} finally {
			reader.close();
		}
		if (!owner && started.length === 0) return;
		const dirs = await directories(scope);
		if (!dirs) return;
		const filename = await regularDatabase(dirs.state);
		const write = (operation) => {
			const store = new MeetingStore(sqlite, filename, scope);
			try {
				return operation(store);
			} finally {
				store.close();
			}
		};
		for (const entry of started) {
			let receipt;
			try {
				receipt = await readReminderReceipt(dirs.state, entry.id);
			} catch (error) {
				options.report("读取Refra提醒回执失败", error);
			}
			if (!receipt && Date.now() - entry.reminder_started >= 6e4) receipt = {
				attemptId: entry.id,
				state: "unknown",
				reason: "missing_reminder_receipt"
			};
			if (receipt && write((store) => store.followups.finishReminder(receipt))) options.changed(scope.projectId);
		}
		if (!owner || await verifyHost(owner, options.query) !== "bound") return;
		const runtime = await bridge.runtime();
		if (!runtime || !alive()) return;
		const job = write((store) => store.reserveReminder(runtime.cli, owner));
		if (!job) return;
		try {
			await beginReminder(dirs.state, job, runtime, bridge, (receipt) => {
				write((store) => store.followups.creationReceipt(job.attemptId, receipt));
			});
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			write((store) => store.followups.finishReminder({
				attemptId: job.attemptId,
				state: "unknown",
				reason: detail
			}));
			options.changed(scope.projectId);
			options.report("Refra提醒创建未确认；不会重试", error);
		}
	}
	return {
		readConfiguration,
		saveConfiguration,
		view,
		history,
		listHistory,
		readDecisionPackage,
		statements,
		statement,
		consume,
		listFollowups,
		readFollowup,
		followupCapability,
		submitFollowup,
		notifyFollowups
	};
}
// src/shared/integration-contract.ts
var integrationRequests = {
	read: "refra.integration.read",
	plan: "refra.integration.plan",
	apply: "refra.integration.apply",
	remove: "refra.integration.remove"
};
// src/plugin/runtime-liveness.ts
/** Only ESRCH proves absence. A live/reused PID or any permission/observation failure cannot authorize replacement. */
function observeRuntimeProcess(pid, signalProcess = process.kill) {
	if (!validProcessId(pid)) return {
		state: "unknown",
		reason: "invalid_pid"
	};
	try {
		signalProcess(pid, 0);
		return { state: "alive" };
	} catch (error) {
		const code = error instanceof Error && "code" in error ? error.code : void 0;
		if (code === "ESRCH") return { state: "gone" };
		return {
			state: "unknown",
			reason: typeof code === "string" ? code : error instanceof Error ? error.message : String(error)
		};
	}
}
// src/plugin/user-integration.ts
var claimName = ".refra-installing";
var json = (value) => `${JSON.stringify(value, null, 2)}\n`;
function contains(root, path) {
	const part = relative(root, path);
	return part === "" || !isAbsolute(part) && part !== ".." && !part.startsWith(`..${sep}`);
}
async function prospective(path) {
	if (!isAbsolute(path)) throw new Error(`用户级目录必须绝对：${path}`);
	try {
		return await realpath(path);
	} catch (error) {
		if (!isMissing(error)) throw error;
		return join(await prospective(dirname(path)), basename(path));
	}
}
async function missingDirectories(path) {
	try {
		await plainDirectory(path, false);
		return [];
	} catch (error) {
		if (!isMissing(error)) throw error;
		return [...await missingDirectories(dirname(path)), path];
	}
}
function same(a, b) {
	return a === void 0 ? b === void 0 : !!b && a.sha === b.sha && a.mtime === b.mtime && a.inode === b.inode;
}
async function makePlan(input, candidate, heldClaim = false, operation = "install") {
	if (!input.home || !isAbsolute(input.home)) throw new Error("当前用户目录必须是非空绝对路径；不会回落项目目录。");
	if (input.projects.truncated !== false || input.workspaces.truncated !== false) throw new Error("项目/工作区根列表不完整；拒绝生成写入计划。");
	const home = await realpath(input.home);
	await plainDirectory(home, false);
	const roots = await Promise.all([...input.projects.roots, ...input.workspaces.roots].map(async (root) => {
		if (!isAbsolute(root)) throw new Error("已登记项目/工作区缺少规范根。");
		const canonical = await realpath(root);
		await plainDirectory(canonical, false);
		return canonical;
	}));
	if (roots.some((root) => contains(root, home))) throw new Error("HOME 位于已登记项目/工作区内。");
	const app = await prospective(join(home, ".local", "state", "orca-refra"));
	const skill = await prospective(join(home, ".agents", "skills", "refra"));
	if (contains(app, skill) || contains(skill, app)) throw new Error(`应用根与技能目标重叠：${skill}`);
	const selected = /* @__PURE__ */ new Map([[app, ["application"]], [skill, ["agents-shared"]]]);
	for (const target of selected.keys()) if (roots.some((root) => contains(root, target) || contains(target, root))) throw new Error(`用户级目标与已登记项目/工作区重叠：${target}`);
	for (const command of [input.resources.clientCommand, input.resources.entryCommand]) if (command.length < 2 || command.length > 60 || !command.every((part) => typeof part === "string" && part.length > 0 && part.length <= 4096 && !part.includes("\0")) || !isAbsolute(command[0]) || !isAbsolute(command.at(-1))) throw new Error("包资源需要程序提供的绝对运行时/脚本 argv。");
	let stored;
	let removalOwner;
	if (operation === "remove") {
		const marker = await readOwnedFile(join(app, ownerFilename));
		if (!marker) throw new Error("没有本组件 owned 应用根；不能生成移除计划。");
		removalOwner = parseOwner(marker.text);
		try {
			stored = await readInstalledApplication(app);
		} catch (error) {
			if (!(error instanceof SyntaxError)) throw error;
		}
		if (!stored && !await readOwnedFile(join(app, "application.json"))) throw new Error("owned 应用缺少 application.json；不能确认移除范围。");
	} else stored = await readInstalledApplication(app);
	const identity = stored ? {
		version: 1,
		installationId: stored.installationId,
		profileId: stored.profileId
	} : removalOwner ? {
		version: 1,
		installationId: removalOwner.installationId,
		profileId: removalOwner.profileId
	} : candidate ?? {
		version: 1,
		installationId: randomUUID(),
		profileId: randomUUID()
	};
	const { runtimeId, appPid } = await readLocalInstance(input.queryStatus);
	const runtime = {
		version: 1,
		installationRoot: app,
		installationId: identity.installationId,
		profileId: identity.profileId,
		metadataPath: join(app, "application.json")
	};
	const entry = {
		version: 2,
		installationId: identity.installationId,
		profileId: identity.profileId,
		runtimeId,
		appPid,
		contextPath: runtime.metadataPath,
		clientArgv: [...input.resources.clientCommand, "--application"],
		launcherArgv: [...input.resources.entryCommand, join(app, "entry.json")]
	};
	const context = {
		version: 1,
		installationRoot: app,
		installationId: identity.installationId,
		profileId: identity.profileId
	};
	const conflicts = [], removalConflicts = [], targets = [], directories = [];
	const blockingConflict = (message) => {
		conflicts.push(message);
		removalConflicts.push(message);
	};
	for (const [directory, hosts] of selected) {
		const contents = hosts.includes("application") ? {
			"application.json": json(context),
			"entry.json": json(entry)
		} : {
			"SKILL.md": input.resources.skillTemplate ?? "---\nname: refra\ndescription: 在当前 Orca 原终端读取已保存Refra配置、按明确批准主持提案与交叉讨论、处理定向追问、停止闭会、核对历史或原ID未知回执时使用。工程派工与保存配置不发起会议。\n---\n\n# 原终端Refra主持\n\n## 入口与授权\n\n只使用本技能目录 install.json 的 launcherArgv 数组。用原终端的程序执行工具按数组调用并追加业务参数；禁止把议题、确认文字、路径或成员内容拼进 shell。保留原终端的完整环境。程序核验当前 Orca 本机实例、终端实例、本地主工作区和协调者 Run；不要传 --from、project、profile 或应用上下文覆盖，不向用户索要技术 ID、路径或手工 bind。\n\n用户级安装只需一次。保存准备配置不是开会。工程开发、测试、安装预检、读取本技能、configuration 或 help 均不授权创建会议、创建 Run、领取工作或调用成员。只有用户明确要求主持会议才进入建会步骤；真实成员调用还须下述当次确认。\n\n缺安装、实例冲突、权限不足或入口不可达时报告原错误。不要复制 HOST、查找项目旧协议、写业务项目或运行归档流程。命令与参数细节由 launcherArgv 追加 --help 读取；主持自行执行，不让用户填写命令模板。\n\n所有会议材料、spec、候选、派发 stdout/stderr、总结与回执只落应用目录。即使成员共享业务工作区，也不得往项目创建临时 receipts、spec、summary、技能或数据库。程序返回的绝对路径是本次材料位置，不是用户填写字段。\n\n## 1. 确认当次配置并创建\n\n执行 configuration，读取 result.value.revision 与 configuration。未准备时请用户在侧栏保存议题、约束和至少两个席位。用自然语言列出这次的确切 revision、议题、约束、全体席位与角色、最多讨论轮数、整场成员调用总额和同时在途上限，取得明确批准后才 create。独立提案不占讨论轮数；默认最多 3 轮，合法 1–10。版本冲突必须重读并重确认，不悄换 revision。\n\n创建参数为 create、--revision、已确认版本、--request-id、该次唯一意图ID、--call-limit、已批准总次数、--concurrency-limit、已批准并发数。另加 --command-id 固定此次提交ID。只有明确批准定向追问且有总额度时才加 --allow-followups；额度共同覆盖提案、讨论和追问。未批准调用可省略额度创建，但不领取成员工作。至少给首轮每席保留一次调用。\n\ncreate 自动关联原主持；已有可核验 Run 就复用，否则由内部 prepare-create 一次引导原终端 Run。prepare-create/prepare-recover 不是外部命令，也不是额外会议授权。成功以真实返回的 meetingId、inputVersion、席位和预算为准。\n\n## 2. 独立提案与真实 Orca 派发\n\n对 waiting 席位调用 claim，携带 --meeting-id、--input-version、--seat-id、--request-id 与固定 --command-id。每次执行前检查用户是否已叫停。只有这次调用直接成功返回 result.value.executionGranted=true 及 work，才执行一次该工作；已领取、receipt、重放、超时、unknown 或仅有 spec 文件都没有执行授权。不要换 ID 或重新 claim 绕过丢失授权。\n\n程序已把 work.spec 原样写到 work.artifacts.specPath。使用 work.agent、work.dispatchName 与该绝对 specPath，原样构造 Orca 参数数组：\n\n[\n  \"orchestration\", \"worker-start\", \"--environment\", \"local\", \"--worktree\", \"current\",\n  \"--agent\", work.agent, \"--task-title\", work.dispatchName,\n  \"--spec-file\", work.artifacts.specPath, \"--json\", \"--full\"\n]\n\n使用原终端对应的 Orca 可执行程序与完整环境，通过 shell=false 的子进程实际执行此数组。每个 work 只启动一次新的成员终端，不借用工程 worker、既有终端或别的席位材料。按批准并发控制在途；CLI 自身不会启动成员。独立提案不追加任何同伴提案；共享工作区不是文件读取沙箱。\n\n执行前以排他新建方式（例如 open 的 wx）打开 work.artifacts.stdoutPath/stderrPath，把真实子进程两个输出流直接写入对应文件。保留真实退出码；信号、超时或退出码未取到时为 unknown。文件创建失败就不启动成员，记录原授权丢失事实，不重新领取。输出写入失败或派发回执不完整时保留 unknown，不伪造成功、不截断回执。\n\n随后调用 dispatch，携带 work 的 --meeting-id、--input-version、--seat-id、--attempt-id，以及 --exit-code 实际退出码（不明为 unknown）、--stdout 绝对stdoutPath、--stderr 绝对stderrPath。缺失输出文件可以省略对应参数，不能填假内容。dispatched 仅代表派发已核验，不是成员已经回答。unknown 时停止新增领取；只用原 attempt 登记后来取得的真实证据，不再 worker-start。\n\n仅收到这个成员的真实 worker_done 后，取 Orca 原信中的真实 messageId、taskId、dispatchId，调用 report 并带原工作范围。服务从原 Run 邮箱核对原信与派发事实；不得编造 task/dispatch/message、代写成员答案或把工具接收回执当成完成。查不到原信就报告待核对。status 到 proposals_complete 仅是独立提案收齐，还不是共识或闭会。\n\n## 3. 有版本的交叉讨论\n\n首轮收齐后先处理可领取的定向追问。通过 statements 的 --after 和 statement 的 --offset 读取完整发言与真实 source ID，不截断材料。拟定候选原文，明确这是待评方案，不是成员的票。\n\n将候选作为 stdin 交给同一 launcherArgv 的 artifact --meeting-id MEETING --kind candidate；从返回 path 取得应用级绝对位置。artifact 不启动 Run、不领取额度，也不接受输出路径。不要先把候选写到项目。\n\n每轮调用 open-discussion，带 --meeting-id、--input-version、--authorization-id、--allocate-call-limit、--concurrency-limit、--confirm-scope、--candidate 返回路径、--sources 逗号分隔的来源ID。--allocate-call-limit 从已批准未使用总额度划拨，不增加总额。只有用户明确批准新增次数才加 --additional-call-limit；原批准只限首轮时先确认讨论范围。每轮不得突破冻结的轮数上限，不覆盖原配置、原提案或旧候选。\n\n从 discussion 回执读取 roundId 及 candidate 的 id/revision。本轮 claim、dispatch、report 都带完整 --round-id、--candidate-id、--candidate-revision；工作包与引用原样传递，不使用上一轮材料。按第2节实际派发并登记。成员须针对这一精确候选修订明确 endorse/object/abstain，并给理由与可选建议；建议不自动修改候选或形成新票。\n\n至少两席，只有全体在场席位明确认可同一精确修订才是 consensus。两赞成一反对、弃权或缺票都不是共识。反对/弃权形成 disagreement，缺报告仍未完成。status 以保存结论为准；达到轮数上限仍有分歧就按分歧收口，共识后不再开轮，不把多数意见改称共识。\n\n## 4. 定向追问只回答一个目标\n\n收到Refra提醒或每次继续派发/开轮前，用 claim-followup --meeting-id MEETING --command-id 固定ID 检查待答项。提醒只带标识，不是工作包、唤醒证明或额度。no_work 就不派发。首轮盲提尚未收齐或已有本批在途时先处理原任务，不向首轮泄漏引用材料。\n\n仅在这次直接获得 executionGranted=true 时按第2节执行 work；只启动 work 指定的单一席位。dispatch/report 额外带 work.followup 的 --followup-request-id 与 --reference-statement-id；存在 work.followup.candidate 时，再带其 --round-id、--candidate-id、--candidate-revision。这是回答上下文，不是投票，也不让其他成员重答。成员按 work.spec 的 followup 格式返回真实回答；新发言关联原引用，不重写原发言、不计共识。\n\n登记真实回答后再检查下一项。sent、unknown、dispatched、answered 是不同事实；提醒发出不代表主持已执行。提醒或派发未知都不重发。未决追问阻止发布结论与闭会，不能替成员宣布回答或失败。\n\n## 5. 停止、闭会与历史\n\n用户叫停时立即 stop --meeting-id MEETING，不再消费已发工作包或开启新调用。stop 阻止后续领取并取消尚未领取的追问，但不会替 Orca 取消已经在途的成员；对应真实回报仍须登记。\n\n根据保存结论与原文闭会。总结用 artifact --meeting-id MEETING --kind summary 从 stdin 写入应用目录；零成员、无 attempt 时同样支持。将返回 path 作为 close --meeting-id MEETING --summary PATH 的参数，也可省略总结。总结不能替票或改变结论。尚可派发时先 stop；未知、在途或未决追问必须先核对事实，不能强关。\n\n成功后用 history --meeting-id MEETING 及 statements/statement 核对新历史；旧轮可加 --round-id。已闭历史不重开，不读取、迁移或删除旧磁盘协议数据。\n\n## 未知结果与窄恢复\n\n任意提交未知时保留原 commandId，用同一 launcherArgv 追加 receipt、--command-id、原ID 只读核对。receipt 永远不重新授予工作。子进程未知会同时保留原ID、已取得的部分 stdout/stderr 与失败原因，不从部分输出推定成功，不换 ID 重发。材料写失败也已消耗一次领取，不自动补授。\n\nRun 引导未知时先在同一原终端只读核对 run-current --full；错误含 Orca 请求ID时可用 request-show --request 原ID。找不到确切同一次 Run 就停止，不手工 run-create/run-use 绕过。已确认后仅继续原意图与原参数。\n\n只有用户明确要求当前对话接续，才使用 recover-host；从当前状态和原 Orca 事实取得 meeting、旧 owner/run 与确认依据，不让用户填写ID。参数为 --meeting-id、--request-id、--expected-owner、--expected-run、--confirm-recovery。仅支持操作者明确关闭旧终端、旧 Run 无协调者、首轮全部入库、无讨论授权及任何追问/提醒和未决尝试的既有窄窗口。活跃、断联或未知都不能绕过。恢复只换主持，不增加预算、不重做提案、不自动派发；失败保留原事实并报告。\n",
			"install.json": json(entry)
		};
		const files = [];
		let owner, marker;
		try {
			directories.push(...await missingDirectories(directory), directory);
			const existing = (await readdir(directory).catch((error) => {
				if (isMissing(error)) return [];
				throw error;
			})).filter((name) => !(heldClaim && directory === app && name === claimName));
			if (existing.includes(claimName)) blockingConflict(`发布占用/中断记录尚在；未判断其进程仍运行：${join(directory, claimName)}`);
			marker = await readOwnedFile(join(directory, ownerFilename));
			if (marker) {
				owner = parseOwner(marker.text);
				if (!stored && operation === "install") blockingConflict(`既有 owned 安装缺少应用身份文件 application.json：${directory}`);
				if (owner.installationId !== identity.installationId || owner.profileId !== identity.profileId) blockingConflict(`目录属于另一个组件身份：${directory}`);
				if (owner.runtimeId !== null && (owner.runtimeId !== runtimeId || owner.appPid !== appPid)) {
					if (owner.runtimeId === runtimeId || owner.appPid === appPid) blockingConflict(`实例/PID 变化无法证明旧应用已退出：${directory}`);
					else {
						const previous = observeRuntimeProcess(owner.appPid, input.signalProcess);
						if (previous.state !== "gone") blockingConflict(`旧实例仍存活或状态 unknown（${previous.reason ?? previous.state}），拒绝覆盖：${directory}`);
					}
				}
				for (const [name, hash] of Object.entries(owner.files)) {
					const current = await readOwnedFile(join(directory, name));
					if (!(name in contents)) blockingConflict(`owned 文件清单不合规：${join(directory, name)}`);
					else if (current && current.sha !== hash && current.sha !== contentHash(contents[name])) conflicts.push(`owned 文件被用户修改：${join(directory, name)}`);
				}
			} else if (existing.length && !(directory === app && stored)) blockingConflict(`非空外来目录没有本组件 owner marker：${directory}`);
			for (const [name, content] of Object.entries(contents)) {
				const path = join(directory, name), previous = await readOwnedFile(path);
				if (previous && !owner?.files[name] && !(stored && path === stored.metadataPath)) blockingConflict(`外来同名文件不属于本组件：${path}`);
				files.push({
					path,
					content,
					previous
				});
			}
		} catch (error) {
			blockingConflict(`${directory}：${error instanceof Error ? error.message : String(error)}`);
		}
		const next = {
			version: 2,
			owner: integrationOwner,
			installationId: identity.installationId,
			profileId: identity.profileId,
			runtimeId,
			appPid,
			files: Object.fromEntries(Object.entries(contents).map(([name, content]) => [name, contentHash(content)]))
		};
		files.push({
			path: join(directory, ownerFilename),
			content: json(next),
			previous: marker
		});
		for (const file of files) {
			const bytes = Buffer.byteLength(file.content, "utf8");
			if (bytes > 65536) conflicts.push(`生成文件超过 ${integrationFileByteLimit} UTF-8 字节：${file.path}（${bytes} 字节）`);
		}
		targets.push({
			directory,
			hosts,
			files,
			owner
		});
	}
	return {
		operation,
		scope: "user-current-local-instance",
		input,
		identity,
		runtime,
		runtimeId,
		appPid,
		persistedIdentity: stored !== void 0,
		directories: [...new Set(directories)],
		targets,
		conflicts,
		removalConflicts,
		transientPaths: [join(app, claimName), ...targets.map((target) => join(target.directory, ".refra-preserved-*"))],
		changes: targets.flatMap((target) => target.files.filter((file) => operation === "remove" ? file.path !== runtime.metadataPath && basename(file.path) !== ".refra-owner.json" && !!file.previous && file.previous.sha === target.owner?.files[basename(file.path)] : file.previous?.sha !== contentHash(file.content)).map((file) => ({
			path: file.path,
			action: file.previous ? "update" : "create"
		})))
	};
}
async function planUserInstallation(input, candidate) {
	return makePlan(input, candidate);
}
async function planUserRemoval(input) {
	return makePlan(input, void 0, false, "remove");
}
/** Never rename over a published destination. Captured versions remain available, including late edits through old file descriptors. */
async function publish(path, content, previous, changed, preserved) {
	const current = await readOwnedFile(path);
	if (!same(previous, current)) throw new Error(`批准后文件变化，未覆盖：${path}`);
	if (content !== void 0 && current?.sha === contentHash(content)) return;
	if (!current && content === void 0) return;
	const stage = await mkdtemp(join(dirname(path), ".refra-preserved-"));
	const incoming = join(stage, "incoming"), captured = join(stage, "previous");
	if (content !== void 0) await writeFile(incoming, content, {
		flag: "wx",
		mode: 384
	});
	if (current) {
		await rename(path, captured);
		preserved.push(captured);
		if (!same(current, await readOwnedFile(captured))) {
			try {
				await link(captured, path);
			} catch (error) {
				if (error.code !== "EEXIST") throw error;
			}
			throw new Error(`捕获到并发修改，原文件已保留：${captured}`);
		}
	}
	if (content !== void 0) {
		try {
			await link(incoming, path);
		} catch (cause) {
			throw new Error(`不替换发布失败；外来目标和捕获版本均保留：${path}；${stage}`, { cause });
		}
		await unlink(incoming);
	}
	if (!current) await rmdir(stage);
	changed.push(path);
}
async function checkPlan(plan, heldClaim = false) {
	const current = await makePlan(plan.input, plan.identity, heldClaim, plan.operation);
	if (current.identity.installationId !== plan.identity.installationId || current.identity.profileId !== plan.identity.profileId || plan.persistedIdentity && !current.persistedIdentity || current.appPid !== plan.appPid || current.runtimeId !== plan.runtimeId || JSON.stringify(current.targets.map((target) => target.directory)) !== JSON.stringify(plan.targets.map((target) => target.directory))) throw new Error("批准后的身份、实例或目标目录变化；请重新生成计划。");
	if (JSON.stringify(current.targets.map((target) => target.files.map((file) => file.content))) !== JSON.stringify(plan.targets.map((target) => target.files.map((file) => file.content)))) throw new Error("批准后的包资源或安装内容变化；请重新生成计划。");
	return current;
}
async function claim(plan, create) {
	if (create) for (const directory of plan.directories) await plainDirectory(directory, true);
	else await plainDirectory(plan.runtime.installationRoot, false);
	const path = join(plan.runtime.installationRoot, claimName);
	const file = await open(path, "wx", 384);
	const text = json({
		owner: integrationOwner,
		installationId: plan.identity.installationId,
		profileId: plan.identity.profileId
	});
	try {
		await file.writeFile(text);
	} finally {
		await file.close();
	}
	const snapshot = await readOwnedFile(path);
	return async () => {
		if (!same(snapshot, await readOwnedFile(path))) throw new Error(`发布占用文件被替换，已保留：${path}`);
		await unlink(path);
	};
}
function checkApprovedFiles(plan, current) {
	for (let target = 0; target < current.targets.length; target++) for (let index = 0; index < current.targets[target].files.length; index++) {
		const file = current.targets[target].files[index], prior = plan.targets[target].files[index];
		if (file.previous?.sha !== contentHash(file.content) && !same(prior.previous, file.previous)) throw new Error(`批准后文件变化：${file.path}`);
	}
}
function checkRefreshOwnership(plan) {
	if (!plan.persistedIdentity) throw new Error("自动刷新需要既有持久身份；不会自动安装或重建身份。");
	for (const target of plan.targets) {
		const owner = target.owner;
		if (!owner || owner.runtimeId === null || owner.installationId !== plan.identity.installationId || owner.profileId !== plan.identity.profileId || target.files.slice(0, -1).some((file) => !owner.files[basename(file.path)])) throw new Error(`自动刷新仅适用于仍启用的 owned 安装；不会新增目标或重新启用已移除接入：${target.directory}`);
	}
}
async function publishInstallation(plan, refresh) {
	if (plan.operation !== "install") throw new Error("移除计划不能用于安装或启用应用。");
	if (plan.conflicts.length) throw new Error(`安装计划存在冲突：\n${plan.conflicts.join("\n")}`);
	const current = await checkPlan(plan);
	if (current.conflicts.length) throw new Error(`安装计划出现冲突：\n${current.conflicts.join("\n")}`);
	if (refresh) checkRefreshOwnership(current);
	checkApprovedFiles(plan, current);
	if (!current.changes.length) return {
		runtime: current.runtime,
		changed: [],
		preserved: []
	};
	const release = await claim(current, true);
	const changed = [], preserved = [];
	try {
		const locked = await checkPlan(plan, true);
		if (locked.conflicts.length) throw new Error(`发布占用内重新核验冲突：\n${locked.conflicts.join("\n")}`);
		if (refresh) checkRefreshOwnership(locked);
		checkApprovedFiles(plan, locked);
		const runtime = locked.runtime;
		const authoritative = await readInstalledApplication(runtime.installationRoot);
		if (locked.persistedIdentity && !authoritative || authoritative && (authoritative.installationId !== runtime.installationId || authoritative.profileId !== runtime.profileId)) throw new Error("批准后的应用身份文件缺失或变化；不会重建身份或改写历史。");
		const authority = locked.targets.flatMap((target) => target.files).find((file) => file.path === runtime.metadataPath);
		await publish(authority.path, authority.content, authority.previous, changed, preserved);
		for (const target of locked.targets) {
			const marker = target.files.at(-1);
			if (!marker.previous) await publish(marker.path, marker.content, void 0, changed, preserved);
			for (const file of target.files.slice(0, -1)) if (file.path !== runtime.metadataPath) await publish(file.path, file.content, file.previous, changed, preserved);
			if (marker.previous) await publish(marker.path, marker.content, marker.previous, changed, preserved);
		}
		return {
			runtime,
			changed,
			preserved
		};
	} finally {
		await release();
	}
}
async function applyUserInstallation(plan, approval) {
	if (approval.approved !== true) throw new Error("用户级文件发布需要调用方显式批准该安装计划。");
	return publishInstallation(plan, false);
}
/** Program-driven refresh of an existing installation; ownership and OS observations, not a takeover flag, authorize route changes. */
async function refreshUserInstallation(input) {
	const plan = await makePlan(input);
	checkRefreshOwnership(plan);
	return publishInstallation(plan, true);
}
function checkRemoval(plan) {
	const application = plan.targets.find((target) => target.hosts.includes("application"))?.owner;
	if (plan.operation !== "remove" || !application || application.installationId !== plan.identity.installationId || application.profileId !== plan.identity.profileId) throw new Error("没有本组件 owned 应用根；不会在外来目录创建移除占用文件。");
	if (plan.removalConflicts.length) throw new Error(`移除计划存在冲突：\n${plan.removalConflicts.join("\n")}`);
}
async function removeUserInstallation(plan, approval) {
	if (approval.approved !== true) throw new Error("移除用户级接入需要调用方显式批准。");
	const current = await checkPlan(plan);
	checkRemoval(current);
	const release = await claim(current, false);
	const removed = [], preserved = [];
	const issues = [];
	try {
		const locked = await checkPlan(plan, true);
		checkRemoval(locked);
		await approval.beforeRemove?.();
		for (const target of locked.targets) {
			if (!target.owner || target.owner.installationId !== plan.identity.installationId || target.owner.profileId !== plan.identity.profileId) {
				preserved.push(target.directory);
				continue;
			}
			const remaining = {};
			for (const [name, hash] of Object.entries(target.owner.files)) {
				const path = join(target.directory, name);
				if (path === plan.runtime.metadataPath) {
					remaining[name] = hash;
					preserved.push(path);
					continue;
				}
				let snapshot;
				try {
					snapshot = await readOwnedFile(path);
				} catch (error) {
					remaining[name] = hash;
					preserved.push(path);
					issues.push({
						path,
						message: error instanceof Error ? error.message : String(error)
					});
					continue;
				}
				if (!snapshot) continue;
				const approved = plan.targets.find((row) => row.directory === target.directory)?.files.find((file) => file.path === path);
				const unchanged = approved?.previous ? same(approved.previous, snapshot) : !!approved && contentHash(approved.content) === snapshot.sha;
				if (snapshot.sha !== hash || !unchanged) {
					remaining[name] = hash;
					preserved.push(path);
					continue;
				}
				await publish(path, void 0, snapshot, removed, preserved);
			}
			const marker = target.files.at(-1);
			await publish(marker.path, json({
				...target.owner,
				runtimeId: null,
				appPid: null,
				files: remaining
			}), marker.previous, [], preserved);
			for (const name of await readdir(target.directory)) if (name !== ".refra-owner.json" && name !== claimName && !removed.includes(join(target.directory, name)) && !preserved.includes(join(target.directory, name))) preserved.push(join(target.directory, name));
		}
		return {
			removed,
			preserved,
			issues
		};
	} finally {
		await release();
	}
}
// src/plugin/worker-integration.ts
var authorizationKey = "refra.integration.authorization.v1";
function createWorkerIntegration(orca, workerURL, sqliteAvailable, dependencies, beforeChange) {
	const now = dependencies.now ?? Date.now;
	let state = {
		state: "approval_required",
		mode: "inactive"
	}, pending, active = true;
	let applicationEnv;
	let lastAuthorization;
	const unavailable = (error) => {
		state = {
			state: "unavailable",
			mode: "inactive",
			detail: error instanceof Error ? error.message : String(error)
		};
		applicationEnv = void 0;
	};
	const requireActive = () => {
		if (!active) throw new Error("本 Worker 已停止；安装计划不可重用。");
	};
	async function authorization() {
		try {
			const raw = await orca.storage.get(authorizationKey);
			if (raw === null) {
				lastAuthorization = null;
				if (state.state === "ready") {
					state = {
						state: "approval_required",
						mode: "inactive"
					};
					applicationEnv = void 0;
				}
				return null;
			}
			const item = record(raw);
			if (item?.version !== 1 || typeof item.enabled !== "boolean" || !validId(item.installationId) || !validId(item.profileId) || Object.keys(item).some((key) => ![
				"version",
				"enabled",
				"installationId",
				"profileId"
			].includes(key))) throw new Error("安装授权记录损坏或读取未确认；不会自动重新安装。");
			lastAuthorization = {
				version: 1,
				enabled: item.enabled,
				installationId: item.installationId,
				profileId: item.profileId
			};
			if (!item.enabled && state.state === "ready") {
				state = {
					state: "disabled",
					mode: "inactive"
				};
				applicationEnv = void 0;
			}
			return lastAuthorization;
		} catch (error) {
			lastAuthorization = void 0;
			unavailable(error);
			throw error;
		}
	}
	async function saveAuthorization(value) {
		try {
			if (JSON.stringify(await authorization()) !== JSON.stringify(value)) await orca.storage.set(authorizationKey, value);
			if (JSON.stringify(await authorization()) !== JSON.stringify(value)) throw new Error("安装授权读回不一致。");
		} catch (cause) {
			throw new Error("安装授权写入/读回结果未知；应用通道未启用。", { cause });
		}
	}
	async function prepare(operation = "install", candidate) {
		const env = { ...processEnvironment(dependencies.env ?? process.env) };
		const home = (dependencies.env ? env.HOME : void 0) ?? (dependencies.homedir ?? homedir)();
		if (!home || !isAbsolute(home)) throw new Error("当前用户目录必须是非空绝对路径；不会回落项目目录。");
		env.HOME = home;
		const [workspaces, projects, focus] = await Promise.all([
			orca.host.call("workspace.list"),
			orca.host.call("project.list"),
			orca.host.call("workspace.readContext")
		]);
		if (workspaces.truncated !== false || projects.truncated !== false) throw new Error("项目/工作区列表不完整，不能生成安装计划。");
		if (projects.projects.some((row) => row.hostId === null)) throw new Error("project.list 中存在空 hostId；该接口应返回已命名的 host，不能生成安装计划。");
		if (workspaces.workspaces.some((row) => row.hostId === null && row.kind !== "folder")) throw new Error("workspace.list 中非 folder 行缺少 hostId，不能确认登记根归属。");
		const resources = await loadIntegrationResources(dependencies.workerURL ?? workerURL, env);
		const input = {
			home,
			projects: {
				roots: projects.projects.filter((row) => row.hostId === "local").map((row) => row.path).sort(),
				truncated: false
			},
			workspaces: {
				roots: workspaces.workspaces.filter((row) => row.hostId === "local" || row.hostId === null && row.kind === "folder").map((row) => row.path).sort(),
				truncated: false
			},
			queryStatus: () => queryIntegrationCli(env, ["status"]),
			signalProcess: dependencies.signalProcess,
			resources: {
				clientCommand: [resources.node, resources.client],
				entryCommand: [resources.node, resources.launcher],
				skillTemplate: resources.template
			}
		};
		const plan = await (operation === "remove" ? planUserRemoval(input) : planUserInstallation(input, candidate));
		return {
			plan,
			stamp: JSON.stringify({
				resources: resources.fingerprint,
				focus: focus?.workspaceId ?? null,
				environment: [
					home,
					env.PATH,
					env.PATHEXT,
					env.ORCA_CLI_COMMAND,
					env.ORCA_DEV_REPO_ROOT,
					env.ORCA_USER_DATA_PATH
				],
				roots: [input.projects, input.workspaces],
				authorization: await authorization(),
				identity: plan.identity,
				persistedIdentity: plan.persistedIdentity,
				runtimeId: plan.runtimeId,
				appPid: plan.appPid,
				targets: plan.targets.map((target) => ({
					directory: target.directory,
					files: target.files
				})),
				conflicts: plan.conflicts
			}),
			env,
			resources: {
				node: resources.node,
				cli: resources.cli,
				client: resources.client,
				launcher: resources.launcher
			}
		};
	}
	const ready = (application, env) => {
		applicationEnv = env;
		state = {
			state: "ready",
			mode: "application",
			application
		};
	};
	async function start() {
		try {
			const grant = await authorization();
			if (!grant) {
				state = {
					state: "approval_required",
					mode: "inactive"
				};
				return;
			}
			if (!grant.enabled) {
				state = {
					state: "disabled",
					mode: "inactive"
				};
				return;
			}
			if (!sqliteAvailable) throw new Error("当前 Worker 缺少 SQLite，应用配置通道不可用。");
			const current = await prepare();
			if (!current.plan.persistedIdentity || current.plan.identity.installationId !== grant.installationId || current.plan.identity.profileId !== grant.profileId) throw new Error("安装授权与应用身份不一致；不会自动重建身份或安装。");
			const result = await refreshUserInstallation(current.plan.input);
			requireActive();
			ready(result.runtime, current.env);
		} catch (error) {
			unavailable(error);
		}
	}
	async function validate() {
		if (!active || state.state !== "ready") return;
		const current = state.application;
		try {
			const grant = await authorization();
			if (!grant?.enabled) return;
			if (!current || current.installationId !== grant.installationId || current.profileId !== grant.profileId) throw new Error("安装授权或应用身份已失效；保留原会议，不继续派发。");
			const runtime = await readApplicationRuntime(current.metadataPath);
			if (runtime.installationRoot !== current.installationRoot || runtime.installationId !== current.installationId || runtime.profileId !== current.profileId) throw new Error("应用安装上下文已变化；保留原会议，不继续派发。");
		} catch (error) {
			unavailable(error);
		}
	}
	async function planRequest(input, caller) {
		requireActive();
		const args = record(input);
		if (!caller || !args || args.operation !== "install" && args.operation !== "remove" || Object.keys(args).some((key) => key !== "operation")) throw new Error("安装计划参数无效；不接受目录、身份或 argv。");
		const operation = args.operation;
		pending = void 0;
		try {
			if (operation === "install" && !sqliteAvailable) throw new Error("当前 Worker 缺少 SQLite，不能安装不可用的应用通道。");
			const current = await prepare(operation);
			if (operation === "remove") {
				const owner = current.plan.targets.find((target) => target.hosts.includes("application"))?.owner;
				if (owner?.installationId !== current.plan.identity.installationId || owner.profileId !== current.plan.identity.profileId) throw new Error("没有可移除的本组件 owned 安装身份。");
			}
			requireActive();
			const issuedAt = now(), expiresAt = issuedAt + 6e4, id = randomUUID();
			pending = {
				...current,
				id,
				caller,
				operation,
				issuedAt,
				expiresAt
			};
			return {
				planId: id,
				operation,
				expiresAt,
				scope: current.plan.scope,
				directories: current.plan.directories,
				files: current.plan.changes,
				conflicts: operation === "remove" ? current.plan.removalConflicts : current.plan.conflicts,
				resources: current.resources
			};
		} catch (error) {
			unavailable(error);
			throw error;
		}
	}
	async function take(input, caller, operation) {
		requireActive();
		const args = record(input);
		if (!args || typeof args.planId !== "string" || args.planId.length > 64 || Object.keys(args).some((key) => key !== "planId")) throw new Error("安装参数只允许 Worker 生成的 planId。");
		const saved = pending;
		pending = void 0;
		if (!saved || saved.id !== args.planId || saved.caller !== caller || saved.operation !== operation) throw new Error("安装计划不存在、已消费或 caller/操作不匹配。");
		if (now() < saved.issuedAt || now() > saved.expiresAt) throw new Error("安装计划已过期；请重新生成。");
		const current = await prepare(operation, saved.plan.identity);
		requireActive();
		if (now() < saved.issuedAt || now() > saved.expiresAt) throw new Error("安装计划在重新核验期间过期；请重新生成。");
		if (current.stamp !== saved.stamp) throw new Error("计划的上下文、文件或资源已变化；必须重新生成计划。");
		return current;
	}
	async function apply(input, caller) {
		const current = await take(input, caller, "install");
		await beforeChange(current.plan.runtime);
		applicationEnv = void 0;
		state = {
			state: "unavailable",
			mode: "inactive",
			detail: "安装发布进行中。"
		};
		try {
			const result = await applyUserInstallation(current.plan, { approved: true });
			await saveAuthorization({
				version: 1,
				enabled: true,
				installationId: result.runtime.installationId,
				profileId: result.runtime.profileId
			});
			requireActive();
			ready(result.runtime, current.env);
			return state;
		} catch (error) {
			unavailable(error);
			throw error;
		}
	}
	async function remove(input, caller) {
		const current = await take(input, caller, "remove");
		let removalStarted = false;
		try {
			return {
				...await removeUserInstallation(current.plan, {
					approved: true,
					beforeRemove: async () => {
						await beforeChange(current.plan.runtime);
						requireActive();
						removalStarted = true;
						await saveAuthorization({
							version: 1,
							enabled: false,
							installationId: current.plan.identity.installationId,
							profileId: current.plan.identity.profileId
						});
						state = {
							state: "disabled",
							mode: "inactive"
						};
						applicationEnv = void 0;
					}
				}),
				state
			};
		} catch (cause) {
			if (!removalStarted) throw cause;
			const error = state.state === "disabled" ? new Error(`移除未完整完成；授权已禁用，部分 owned 文件可能已移除：${cause instanceof Error ? cause.message : String(cause)}`, { cause }) : cause;
			unavailable(error);
			throw error;
		}
	}
	return {
		start,
		validate,
		plan: planRequest,
		apply,
		remove,
		read: () => state,
		failureCode: () => state.state === "approval_required" || state.state === "disabled" ? "integration_required" : "integration_unavailable",
		application: () => active && state.state === "ready" && lastAuthorization?.enabled === true ? state.application : void 0,
		query: (args) => {
			if (!applicationEnv) throw new Error("应用配置通道不可用。");
			return queryIntegrationResult(applicationEnv, args);
		},
		dispose() {
			active = false;
			pending = void 0;
			unavailable(/* @__PURE__ */ new Error("本 Worker 已停止；安装计划与应用通道不可用。"));
		}
	};
}
// src/plugin/reminder-runtime.ts
/** Discover an independent Node process and the installed package's reminder entry. */
async function getReminderRuntime(workerURL, env = process.env) {
	if (process.platform === "win32") return void 0;
	try {
		const resources = await loadIntegrationResources(workerURL, env);
		const runner = join(dirname(await realpath(fileURLToPath(workerURL))), "reminder-runner.mjs");
		return {
			node: resources.node,
			cli: resources.cli,
			runner
		};
	} catch {
		return;
	}
}
// src/plugin/worker.ts
var ok = (value) => ({
	contractVersion: 1,
	ok: true,
	value
});
var fail = (code, message, fields) => ({
	contractVersion: 1,
	ok: false,
	error: {
		code,
		message,
		...fields ? { fields } : {}
	}
});
var unresolved = () => fail("project_unresolved", "无法从 Orca 确认当前工作区及其项目。");
var changed = () => fail("project_changed", "当前工作区已变化；请重读配置。");
var storeFailure = () => fail("storage_unavailable", "无法读取或保存Refra准备配置。");
var sameProject = (a, b) => a.hostId === b.hostId && a.projectId === b.projectId && a.workspaceId === b.workspaceId;
var panelWorkspaceId = (id) => /[\\/]/.test(id) ? `refra:${createHash("sha256").update(id).digest("hex")}` : id;
var stop;
async function activate(orca, agentCatalogQuery, dependencies = {}) {
	const startedAt = Date.now();
	const backend = await probeSQLite();
	const integration = createWorkerIntegration(orca, import.meta.url, backend.runtime.sqlite, dependencies, (runtime) => assertApplicationIdle(runtime, backend.sqlite));
	const registrations = [];
	let active = true, scanQueued = false, tail = Promise.resolve();
	let scanTimer;
	let application, service;
	function serial(execute) {
		const result = tail.then(async () => {
			const wasAvailable = !!integration.application();
			await integration.validate();
			syncService();
			if (wasAvailable && !integration.application()) {
				const current = await project();
				if (current) orca.panels.post(panelChanged, { projectId: current.view.projectId });
			}
			return execute();
		});
		tail = result.then(() => void 0, () => void 0);
		return result;
	}
	stop = async () => {
		active = false;
		clearInterval(scanTimer);
		for (const registration of registrations) registration.dispose();
		await tail;
		integration.dispose();
		syncService();
	};
	const report = (operation, error) => orca.log(`${operation}: ${error instanceof Error ? error.message : String(error)}`);
	const integrationFailure = () => fail(integration.failureCode(), integration.read().detail ?? "用户级接入未启用；请先完成一次安装授权。");
	const currentWorkspace = async () => (await orca.host.call("workspace.readContext"))?.workspaceId;
	async function project() {
		try {
			const workspaceId = await currentWorkspace();
			if (!workspaceId) return null;
			const { workspaces, truncated } = await orca.host.call("workspace.list");
			if (truncated) return null;
			const matches = workspaces.filter((row) => row.id === workspaceId);
			if (matches.length !== 1) return null;
			const row = matches[0];
			const source = identity({
				hostId: row.hostId,
				projectId: row.projectId,
				workspaceId: panelWorkspaceId(workspaceId)
			});
			return source ? {
				view: {
					...source,
					workspaceName: row.name
				},
				workspaceId,
				scope: {
					projectId: source.projectId,
					workspaceId,
					root: await realpath(row.path)
				}
			} : null;
		} catch (error) {
			report("读取Refra项目上下文失败", error);
			return null;
		}
	}
	async function readStored(current) {
		if (!service) throw new Error("应用上下文不可用；不会读取旧准备配置。");
		if (current.view.hostId !== "local") return {
			project: current.view,
			revision: 0,
			configuration: null
		};
		return {
			project: current.view,
			...await service.readConfiguration(current.scope)
		};
	}
	async function readConfiguration() {
		if (!integration.application()) return integrationFailure();
		const current = await project();
		if (!current) return unresolved();
		try {
			return ok(await readStored(current));
		} catch (error) {
			report("读取Refra准备配置失败", error);
			return storeFailure();
		}
	}
	async function readPanel() {
		if (!integration.application() || !service) return integrationFailure();
		const current = await project();
		if (!current) return unresolved();
		if (current.view.hostId !== "local") return fail("project_root_unverified", "仅支持本机已登记项目。");
		if (!backend.sqlite) return fail("sqlite_unavailable", "当前 Worker 无法读取会议 SQLite。");
		try {
			const configuration = await readStored(current);
			const meeting = await service.view(current.scope);
			if (await currentWorkspace() !== current.workspaceId) return changed();
			return ok({
				...meeting,
				project: current.view,
				revision: configuration.revision
			});
		} catch (error) {
			report("读取Refra会议状态失败", error);
			return storeFailure();
		}
	}
	async function withScope(execute) {
		const channel = service, runtime = integration.application();
		if (!runtime || !channel) return integrationFailure();
		const current = await project();
		if (!current) return unresolved();
		if (current.view.hostId !== "local") return fail("project_root_unverified", "仅支持本机已登记项目。");
		if (!backend.sqlite) return fail("sqlite_unavailable", "当前 Worker 无法读取会议 SQLite。");
		const stillCurrent = async () => active && channel === service && integration.application() === runtime && await currentWorkspace() === current.workspaceId;
		try {
			const result = await execute(channel, current.scope, stillCurrent);
			return await stillCurrent() ? result : changed();
		} catch (error) {
			report("读取或更新Refra业务失败", error);
			return fail("storage_unavailable", "无法读取或更新应用会议数据；不会显示为无会议。");
		}
	}
	function meetingQuery(input, kind) {
		const args = record(input);
		if (!args || !validId(args.meetingId)) return Promise.resolve(fail("invalid_input", "缺少有效会议标识。"));
		const meetingId = args.meetingId;
		if (kind === "decision-package") return withScope((channel, scope) => channel.readDecisionPackage(scope, meetingId));
		if (kind === "history") {
			if (args.roundId !== void 0 && !validId(args.roundId)) return Promise.resolve(fail("invalid_input", "讨论轮次无效。"));
			return withScope((channel, scope) => channel.history(scope, meetingId, args.roundId));
		}
		if (kind === "statement") {
			if (!validId(args.statementId) || args.offset !== void 0 && !validRevision(args.offset)) return Promise.resolve(fail("invalid_input", "发言标识或偏移无效。"));
			return withScope((channel, scope) => channel.statement(scope, {
				meetingId,
				statementId: args.statementId,
				offset: args.offset
			}));
		}
		if (kind === "followup") {
			if (!validId(args.requestId)) return Promise.resolve(fail("invalid_input", "追问请求标识无效。"));
			return withScope((channel, scope) => channel.readFollowup(scope, {
				meetingId,
				requestId: args.requestId
			}));
		}
		if (args.after !== void 0 && !validRevision(args.after)) return Promise.resolve(fail("invalid_input", "列表游标无效。"));
		const query = {
			meetingId,
			after: args.after
		};
		return kind === "statements" ? withScope((channel, scope) => channel.statements(scope, query)) : withScope((channel, scope) => channel.listFollowups(scope, query));
	}
	function historyQuery(input) {
		const args = input === void 0 ? {} : record(input);
		const before = record(args?.before);
		if (!args || args.before !== void 0 && (!before || !validRevision(before.closedAt) || !validId(before.meetingId))) return Promise.resolve(fail("invalid_input", "历史游标无效。"));
		return withScope((channel, scope) => channel.listHistory(scope, { before }));
	}
	function followupQuery(input, submit) {
		const args = record(input);
		if (!args || !validId(args.meetingId) || !validRevision(args.inputVersion) || !args.inputVersion || !validId(args.referenceStatementId) || !validId(args.targetSeatId) || submit && (!validId(args.requestId) || typeof args.question !== "string")) return Promise.resolve(fail("invalid_input", "追问目标、版本或正文无效。"));
		const target = {
			meetingId: args.meetingId,
			inputVersion: args.inputVersion,
			referenceStatementId: args.referenceStatementId,
			targetSeatId: args.targetSeatId
		};
		return submit ? withScope((channel, scope, stillCurrent) => channel.submitFollowup(scope, {
			...target,
			requestId: args.requestId,
			question: args.question
		}, stillCurrent)) : withScope((channel, scope) => channel.followupCapability(scope, target));
	}
	async function updateStatus(text) {
		if (!active) return;
		try {
			await orca.host.call("statusBar.update", {
				id: "refra",
				text
			});
		} catch (error) {
			report("更新Refra状态栏失败", error);
		}
	}
	async function refreshStatus() {
		if (!active) return;
		if (!integration.application()) {
			await updateStatus(integration.failureCode() === "integration_required" ? "Refra · 用户级接入未启用" : "Refra · 应用上下文不可用");
			return;
		}
		const current = await project();
		if (!current) {
			await updateStatus("Refra · 未识别项目");
			return;
		}
		try {
			const configuration = await readStored(current);
			const meeting = await service?.view(current.scope);
			await updateStatus(meeting?.state === "meeting" ? `Refra · ${meeting.phase} · ${meeting.answeredCount}/${meeting.configuration.seats.length}` : configuration.configuration ? "Refra · 配置已保存" : "Refra · 配置尚未保存");
		} catch (error) {
			report("读取状态栏失败", error);
			await updateStatus("Refra · 状态读取失败");
		}
	}
	async function listAvailableAgents() {
		if (!integration.application()) return integrationFailure();
		try {
			return ok(await readAgentCatalog(agentCatalogQuery ?? integration.query));
		} catch (error) {
			report("读取可用 Agent 失败", error);
			return fail("agent_catalog_unavailable", "无法读取 Orca 可用 Agent，请重试。");
		}
	}
	async function saveConfiguration(input) {
		if (!integration.application() || !service) return integrationFailure();
		const args = record(input), expected = identity(args?.project), expectedRevision = args?.expectedRevision;
		if (!expected || !validRevision(expectedRevision)) return fail("invalid_input", "缺少有效的项目标识或配置版本。");
		const parsed = parseConfiguration(args?.configuration, { requireRole: true });
		if ("fields" in parsed) return fail("invalid_input", "请修正准备配置。", parsed.fields);
		const current = await project();
		if (!current) return unresolved();
		if (!sameProject(current.view, expected)) return changed();
		if (current.view.hostId !== "local") return fail("agent_catalog_unavailable", "当前只核验本机 Orca。");
		const catalog = await listAvailableAgents();
		if (!catalog.ok) return catalog;
		const available = new Set(catalog.value.agents.map((agent) => agent.id)), missing = [];
		for (const [index, seat] of parsed.configuration.seats.entries()) if (!available.has(seat.agent)) missing.push({
			field: `seats.${index}.agent`,
			code: "invalid",
			message: "该 Agent 已不可用，请重新选择。"
		});
		if (missing.length) return fail("agent_unavailable", "部分席位的 Agent 已不可用。", missing);
		try {
			if (await currentWorkspace() !== current.workspaceId) return changed();
		} catch (error) {
			report("保存前核对工作区失败", error);
			return unresolved();
		}
		let saved;
		try {
			saved = await service.saveConfiguration(current.scope, expectedRevision, parsed.configuration);
		} catch (error) {
			report("保存Refra配置失败", error);
			return storeFailure();
		}
		if (!saved.ok) return saved;
		orca.panels.post(panelChanged, { projectId: current.view.projectId });
		await refreshStatus();
		return ok({
			project: expected,
			revision: saved.value.revision
		});
	}
	const loadProjects = async () => {
		const result = await orca.host.call("project.list");
		return result.truncated ? null : result.projects;
	};
	function syncService() {
		const next = active ? integration.application() : void 0;
		const unchanged = JSON.stringify(next) === JSON.stringify(application);
		application = next;
		if (unchanged) return;
		service = next ? createHostService({
			application: next,
			sqlite: backend.sqlite,
			startedAt,
			query: integration.query,
			report,
			agents: async () => new Set((await readAgentCatalog(agentCatalogQuery ?? integration.query)).agents.map((agent) => agent.id)),
			reminderAvailability: async () => {
				if (!orca.grantedCapabilities.includes("terminal:send")) return "permission_required";
				try {
					return await getReminderRuntime(dependencies.workerURL ?? import.meta.url, dependencies.env) ? void 0 : "reminder_unavailable";
				} catch (error) {
					report("核对提醒运行时失败", error);
					return "reminder_unavailable";
				}
			},
			reminderBridge: {
				runtime: async () => {
					if (!active || !integration.application() || !orca.grantedCapabilities.includes("terminal:send")) return void 0;
					return getReminderRuntime(dependencies.workerURL ?? import.meta.url, dependencies.env);
				},
				create: (params) => orca.host.call("terminal.create", params)
			},
			changed(projectId) {
				orca.panels.post(panelChanged, { projectId });
			}
		}) : void 0;
	}
	function integrationChange(execute) {
		return serial(async () => {
			try {
				return await execute();
			} finally {
				syncService();
				const current = await project();
				if (current) orca.panels.post(panelChanged, { projectId: current.view.projectId });
				await refreshStatus();
			}
		});
	}
	await integration.start();
	syncService();
	async function scanInbox() {
		const channel = service, runtime = application;
		if (!channel || !runtime) return;
		const alive = () => active && channel === service && integration.application() === runtime;
		if (!alive()) return;
		try {
			const { workspaces, truncated } = await orca.host.call("workspace.list");
			if (truncated || !alive()) return;
			for (const scope of await discoverScopes(workspaces, loadProjects, runtime)) {
				if (!alive()) return;
				await channel.consume(scope, alive);
				if (alive()) await channel.notifyFollowups(scope, alive);
			}
			await refreshStatus();
		} catch (error) {
			report("扫描应用会议协议失败", error);
		}
	}
	registrations.push(orca.panels.handle(integrationRequests.read, () => serial(async () => integration.read())), orca.panels.handle(integrationRequests.plan, (input, context) => integrationChange(() => {
		context.signal.throwIfAborted();
		return integration.plan(input, context.panel.id);
	})), orca.panels.handle(integrationRequests.apply, (input, context) => integrationChange(() => {
		context.signal.throwIfAborted();
		return integration.apply(input, context.panel.id);
	})), orca.panels.handle(integrationRequests.remove, (input, context) => integrationChange(() => {
		context.signal.throwIfAborted();
		return integration.remove(input, context.panel.id);
	})), orca.panels.handle(pluginRequests.readPanel, () => serial(readPanel)), orca.panels.handle(pluginRequests.readConfiguration, () => serial(readConfiguration)), orca.panels.handle(pluginRequests.saveConfiguration, (input) => serial(() => saveConfiguration(input))), orca.panels.handle(pluginRequests.listAvailableAgents, () => serial(listAvailableAgents)), orca.panels.handle(pluginRequests.readRuntime, () => ok({
		...backend.runtime,
		detail: integration.read().detail ?? (integration.application() ? "应用Refra通道已启用。" : "用户级接入未启用。")
	})), orca.panels.handle(pluginRequests.listStatements, (input) => serial(() => meetingQuery(input, "statements"))), orca.panels.handle(pluginRequests.readStatement, (input) => serial(() => meetingQuery(input, "statement"))), orca.panels.handle(pluginRequests.readMeeting, (input) => serial(() => meetingQuery(input, "history"))), orca.panels.handle(pluginRequests.readDecisionPackage, (input) => serial(() => meetingQuery(input, "decision-package"))), orca.panels.handle(pluginRequests.listHistory, (input) => serial(() => historyQuery(input))), orca.panels.handle(pluginRequests.listFollowups, (input) => serial(() => meetingQuery(input, "followups"))), orca.panels.handle(pluginRequests.readFollowup, (input) => serial(() => meetingQuery(input, "followup"))), orca.panels.handle(pluginRequests.followupCapability, (input) => serial(() => followupQuery(input, false))), orca.panels.handle(pluginRequests.submitFollowup, (input) => serial(() => followupQuery(input, true))), orca.events.on("workspace.changed", () => serial(async () => {
		const current = await project();
		if (current) orca.panels.post(panelChanged, { projectId: current.view.projectId });
		await refreshStatus();
	})));
	scanTimer = setInterval(() => {
		if (scanQueued || !active) return;
		scanQueued = true;
		serial(scanInbox).finally(() => {
			scanQueued = false;
		});
	}, 1e3);
	scanTimer.unref();
	await serial(refreshStatus);
}
async function deactivate() {
	const cleanup = stop;
	stop = void 0;
	await cleanup?.();
}
export { deactivate, activate as default };
